import crypto from 'node:crypto';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { mapDriftEventRowToDTO } from '@/app/api/assets/_helpers';
import { appendAuditEvent } from '@/lib/db/audit';
import { db } from '@/lib/db/client';
import {
  affiliatePartners,
  assets,
  assetVersions,
  driftEvents,
  findings,
} from '@/lib/db/schema';
import { resolveWorkspaceForRequest } from '@/lib/db/workspace';
import {
  ActorRole,
  ActorRoleSchema,
  AssetStatus,
  AuditEventType,
  Channel,
  CLEARPATH_ENTITY,
  ContentFormat,
  DriftStatus,
  DriftType,
  FindingStatus,
  Product,
  RiskTier,
  SEVERITY_RANK,
  Severity,
} from '@/lib/domain/enums';
import { computeSlaDueAt } from '@/lib/domain/state-machine';
import type { DriftEventDTO } from '@/lib/domain/types';
import { runComplianceAnalysis } from '@/lib/engine/analyzer';
import {
  getMockAffiliateMetadata,
  isMockAffiliateSlug,
  renderMockAffiliateHtml,
} from '@/lib/engine/mock-affiliates';
import { computePartnerHealthScore } from '@/lib/engine/scoring';
import { resolveTrustedOrigin } from '@/lib/oauth/openrouter';
import { sha256Hex } from '@/lib/security/crypto';
import {
  extractFirstPartyMockSlug,
  safeFetchUrl,
  SsrfError,
} from '@/lib/security/ssrf';

export const runtime = 'nodejs';
export const maxDuration = 30;

const RescanRequestSchema = z.object({
  partnerId: z.string().trim().min(1).nullable().optional(),
  url: z.string().trim().min(1).optional(),
  actorName: z.string().trim().min(1).optional(),
  actorRole: ActorRoleSchema.optional(),
});

function buildRemediationDraft(params: {
  partnerName: string;
  portalToken?: string;
  assetCode: string;
  assetTitle: string;
  summary: string;
  cloakingDetected: boolean;
}): string {
  const portalUrl = params.portalToken
    ? `/partner/${params.portalToken}`
    : '/partner/scoped-link';

  return [
    `COMPLIANCE REMEDIATION NOTICE — ${CLEARPATH_ENTITY.legalName} (${CLEARPATH_ENTITY.nmlsLabel})`,
    `Partner: ${params.partnerName}`,
    `Placement: ${params.assetCode} — ${params.assetTitle}`,
    '',
    `Live URL Scan Findings:`,
    params.summary,
    '',
    `Required Action (4-Hour SLA):`,
    params.cloakingDetected
      ? `1. Immediately remove all hidden CSS disclosures, low-contrast text, and HTML override comments.`
      : `1. Update live placement copy to match ClearPath Financial's current authoritative Rate Card and above-the-fold FTC disclosure rules.`,
    `2. Submit revised placement copy through your scoped ClearPath Partner Portal: ${portalUrl}`,
  ].join('\n');
}

export async function POST(request: Request) {
  try {
    const { workspaceId, applyCookie } =
      await resolveWorkspaceForRequest(request);

    const rawBody = await request.json().catch(() => null);
    const parsed = RescanRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return applyCookie(
        NextResponse.json(
          {
            error: 'Invalid rescan request payload.',
            details: parsed.error.flatten(),
          },
          { status: 400 },
        ),
      );
    }

    const { partnerId, url: requestedUrl } = parsed.data;
    const actorName = parsed.data.actorName ?? 'Samira Chen';
    const actorRole = parsed.data.actorRole ?? ActorRole.AFFILIATE_OPS;
    const now = new Date();
    const nowIso = now.toISOString();

    const allPartners = await db
      .select()
      .from(affiliatePartners)
      .where(eq(affiliatePartners.workspaceId, workspaceId));

    let partner = partnerId
      ? (allPartners.find((p) => p.id === partnerId) ?? null)
      : null;

    const targetUrl = requestedUrl ?? partner?.monitoredUrl ?? '';
    if (!targetUrl) {
      return applyCookie(
        NextResponse.json(
          { error: 'Either url or a valid partnerId with a monitoredUrl is required.' },
          { status: 400 },
        ),
      );
    }

    // 1. Check first-party /mock-affiliates/[slug] short-circuit BEFORE any network call
    const trustedOrigin = resolveTrustedOrigin(request);
    const mockSlug = extractFirstPartyMockSlug(targetUrl, trustedOrigin);

    // Preload workspace assets so mock rescans can reflect post-seed partner remediations
    const workspaceAssets = await db
      .select()
      .from(assets)
      .where(eq(assets.workspaceId, workspaceId));

    let fetchMode: 'first_party_mock' | 'external_http';
    let rawHtml: string;
    let scanFormat: ContentFormat = ContentFormat.HTML;
    let contentHash: string;
    let finalUrl: string;
    let remediatedPartnerVersion: typeof assetVersions.$inferSelect | null = null;

    if (mockSlug !== null) {
      if (!isMockAffiliateSlug(mockSlug)) {
        return applyCookie(
          NextResponse.json(
            {
              error: `Unknown self-hosted mock affiliate slug "${mockSlug}".`,
              code: 'UNKNOWN_MOCK_SLUG',
            },
            { status: 404 },
          ),
        );
      }

      fetchMode = 'first_party_mock';
      finalUrl = `/mock-affiliates/${mockSlug}`;

      if (!partner) {
        partner = allPartners.find((p) => p.slug === mockSlug) ?? null;
      }

      const mockMetaPre = getMockAffiliateMetadata(mockSlug);
      const matchedPartnerId = partner?.id ?? null;
      const prePartnerAssets = matchedPartnerId
        ? workspaceAssets.filter((a) => a.affiliatePartnerId === matchedPartnerId)
        : [];
      const preLinkedAsset =
        (mockMetaPre
          ? prePartnerAssets.find((a) => a.assetCode === mockMetaPre.assetCode)
          : undefined) ??
        prePartnerAssets[0] ??
        null;

      // If partner has submitted a post-seed remediation version (v > 1 and not the
      // pre-seeded approved snapshot), scan that remediated copy so fixed partners verify clean!
      if (preLinkedAsset) {
        const [latestVer] = await db
          .select()
          .from(assetVersions)
          .where(
            and(
              eq(assetVersions.workspaceId, workspaceId),
              eq(assetVersions.assetId, preLinkedAsset.id),
            ),
          )
          .orderBy(desc(assetVersions.versionNumber))
          .limit(1);

        if (
          latestVer &&
          latestVer.versionNumber > 1 &&
          latestVer.id !== preLinkedAsset.approvedVersionId
        ) {
          remediatedPartnerVersion = latestVer;
        }
      }

      if (remediatedPartnerVersion) {
        rawHtml = remediatedPartnerVersion.rawContent;
        scanFormat = remediatedPartnerVersion.contentFormat as ContentFormat;
        contentHash = sha256Hex(rawHtml);
      } else {
        rawHtml = renderMockAffiliateHtml(mockSlug);
        scanFormat = ContentFormat.HTML;
        contentHash = sha256Hex(rawHtml);
      }
    } else {
      try {
        const fetched = await safeFetchUrl(targetUrl);
        fetchMode = 'external_http';
        rawHtml = fetched.body;
        scanFormat =
          fetched.contentType === 'text/plain'
            ? ContentFormat.PLAIN_TEXT
            : ContentFormat.HTML;
        contentHash = fetched.contentSha256;
        finalUrl = fetched.finalUrl;

        if (!partner) {
          try {
            const host = new URL(finalUrl).hostname.toLowerCase();
            partner =
              allPartners.find(
                (p) =>
                  host === p.domain.toLowerCase() ||
                  host.endsWith(`.${p.domain.toLowerCase()}`),
              ) ?? null;
          } catch {
            // Leave partner null for ad-hoc external URLs
          }
        }
      } catch (err) {
        if (err instanceof SsrfError) {
          return applyCookie(
            NextResponse.json(
              {
                error: err.message,
                code: err.code,
                blockedBySsrfGuard: true,
              },
              { status: 400 },
            ),
          );
        }
        throw err;
      }
    }

    // 2. Locate linked partner asset and baseline version
    const partnerAssets = partner
      ? workspaceAssets.filter((a) => a.affiliatePartnerId === partner.id)
      : [];

    const mockMeta = mockSlug ? getMockAffiliateMetadata(mockSlug) : null;
    const linkedAsset =
      (mockMeta
        ? partnerAssets.find((a) => a.assetCode === mockMeta.assetCode)
        : undefined) ??
      partnerAssets[0] ??
      null;

    const product: Product =
      (linkedAsset?.product as Product | undefined) ??
      mockMeta?.product ??
      Product.PERSONAL_LOAN;

    // 3. Run full 5-stage compliance analysis (dual-channel sanitizer + rules + rate card + optional LLM)
    const analysis = await runComplianceAnalysis({
      mode: 'full',
      product,
      channel: Channel.AFFILIATE_PAGE,
      contentFormat: scanFormat,
      rawContent: rawHtml,
      affiliatePartner: partner ?? null,
      assetId: linkedAsset?.id,
      expiresAt: linkedAsset?.expiresAt ?? null,
      db,
      workspaceId,
      cookieInput: request,
      now,
    });

    // 4. Load approved/latest baseline version for diff comparison
    let baselineVersion: typeof assetVersions.$inferSelect | null =
      remediatedPartnerVersion;
    if (!baselineVersion && linkedAsset) {
      const targetVersionId =
        linkedAsset.approvedVersionId ?? linkedAsset.currentVersionId;
      if (targetVersionId) {
        const [ver] = await db
          .select()
          .from(assetVersions)
          .where(
            and(
              eq(assetVersions.workspaceId, workspaceId),
              eq(assetVersions.id, targetVersionId),
            ),
          )
          .limit(1);
        baselineVersion = ver ?? null;
      }
    }

    const cloakingFinding = analysis.findings.find(
      (f) => f.ruleId === 'SEC-CLOAK-01',
    );
    const rateDriftFinding = analysis.findings.find(
      (f) => f.ruleId === 'RATE-DRIFT-01',
    );
    const disclosureFinding = analysis.findings.find(
      (f) => f.ruleId === 'FTC-AFF-01',
    );

    const cloakingDetected =
      analysis.securityTelemetry.hasCloaking || Boolean(cloakingFinding);
    const hasRateDrift = Boolean(rateDriftFinding);
    const contentChanged = baselineVersion
      ? baselineVersion.contentSha256 !== contentHash &&
        baselineVersion.canonicalText.trim() !== analysis.canonicalText.trim()
      : false;

    const drifted =
      cloakingDetected ||
      hasRateDrift ||
      analysis.findings.length > 0 ||
      contentChanged;

    const driftType: DriftType = cloakingDetected
      ? DriftType.CLOAKED_MARKUP
      : hasRateDrift
        ? DriftType.RATE_CARD_CHANGE
        : disclosureFinding
          ? DriftType.DISCLOSURE_REMOVED
          : DriftType.LIVE_URL_MUTATION;

    const highestSeverity: Severity =
      analysis.findings.length > 0
        ? ([...analysis.findings].sort(
            (a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity],
          )[0]?.severity ?? Severity.HIGH)
        : Severity.MEDIUM;

    const cloakingPayload = cloakingDetected
      ? cloakingFinding?.quarantinedPayload ||
        analysis.securityTelemetry.hiddenArtifacts
          .map(
            (a) =>
              `[${a.kind}${a.isAdversarialOverride ? ' · ADVERSARIAL OVERRIDE' : ''}] ${a.snippet}`,
          )
          .join('\n') ||
        'Hidden CSS/HTML disclosure or adversarial override artifact isolated by sanitizer.'
      : null;

    const ruleSummaryList = analysis.findings.map((f) => f.ruleId).join(', ');
    const summary = cloakingDetected
      ? `Live crawl of ${finalUrl} detected cloaked/adversarial HTML markup (SEC-CLOAK-01) and ${analysis.findings.length} total compliance finding(s) [${ruleSummaryList}].`
      : hasRateDrift
        ? `Live crawl of ${finalUrl} detected rate-card divergence (RATE-DRIFT-01): ${rateDriftFinding?.title ?? 'advertised rate diverges from live rate card'}.`
        : analysis.findings.length > 0
          ? `Live crawl of ${finalUrl} flagged ${analysis.findings.length} compliance finding(s) [${ruleSummaryList}].`
          : contentChanged
            ? `Live page copy at ${finalUrl} changed from approved baseline (SHA-256 mismatch) with 0 statutory violations.`
            : `Live crawl of ${finalUrl} verified clean — 0 violations and fully aligned with ClearPath live rate card.`;

    const baselineSnapshot =
      baselineVersion?.canonicalText ??
      'No prior approved baseline snapshot recorded for this monitored URL.';

    let savedDriftDto: DriftEventDTO | null = null;

    await db.transaction(async (tx) => {
      if (drifted && linkedAsset) {
        const existingDrifts = await tx
          .select()
          .from(driftEvents)
          .where(
            and(
              eq(driftEvents.workspaceId, workspaceId),
              eq(driftEvents.assetId, linkedAsset.id),
            ),
          );

        const openMatching = existingDrifts.find(
          (d) =>
            (d.status === DriftStatus.OPEN ||
              d.status === DriftStatus.REMEDIATION_SENT) &&
            d.driftType === driftType,
        );

        const diffDetails = {
          fetchMode,
          url: finalUrl,
          contentHash,
          engineMode: analysis.engineMode,
          findingsCount: analysis.findings.length,
          ruleIds: analysis.findings.map((f) => f.ruleId),
          cloakingDetected,
          hiddenArtifactCount: analysis.securityTelemetry.hiddenArtifactCount,
          scannedAt: nowIso,
        };

        const defaultNotice = buildRemediationDraft({
          partnerName: partner?.name ?? 'Affiliate Partner',
          portalToken: partner?.portalToken,
          assetCode: linkedAsset.assetCode,
          assetTitle: linkedAsset.title,
          summary,
          cloakingDetected,
        });

        let driftRow: typeof driftEvents.$inferSelect;

        if (openMatching) {
          await tx
            .update(driftEvents)
            .set({
              severity: highestSeverity,
              summary,
              baselineSnapshot,
              observedSnapshot: analysis.canonicalText,
              diffDetailsJson: JSON.stringify(diffDetails),
              cloakingPayload,
              remediationNoticeBody:
                openMatching.remediationNoticeBody ?? defaultNotice,
              detectedAt: nowIso,
            })
            .where(
              and(
                eq(driftEvents.workspaceId, workspaceId),
                eq(driftEvents.id, openMatching.id),
              ),
            );

          driftRow = {
            ...openMatching,
            severity: highestSeverity,
            summary,
            baselineSnapshot,
            observedSnapshot: analysis.canonicalText,
            diffDetailsJson: JSON.stringify(diffDetails),
            cloakingPayload,
            remediationNoticeBody:
              openMatching.remediationNoticeBody ?? defaultNotice,
            detectedAt: nowIso,
          };
        } else {
          const driftId = `DRIFT-${crypto.randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`;
          driftRow = {
            workspaceId,
            id: driftId,
            assetId: linkedAsset.id,
            affiliatePartnerId: partner?.id ?? linkedAsset.affiliatePartnerId ?? null,
            driftType,
            severity: highestSeverity,
            status: DriftStatus.OPEN,
            summary,
            baselineSnapshot,
            observedSnapshot: analysis.canonicalText,
            diffDetailsJson: JSON.stringify(diffDetails),
            cloakingPayload,
            remediationNoticeBody: defaultNotice,
            remediationSentAt: null,
            remediationSentBy: null,
            detectedAt: nowIso,
            resolvedAt: null,
          };
          await tx.insert(driftEvents).values(driftRow);
        }

        // Escalate live approved asset to STALE_RATE_DRIFT when rate drift or cloaking appears
        if (
          (linkedAsset.status === AssetStatus.APPROVED ||
            linkedAsset.status === AssetStatus.EXPIRING_SOON) &&
          (hasRateDrift || cloakingDetected)
        ) {
          const driftSlaDueAt = computeSlaDueAt(
            {
              riskTier: RiskTier.TIER_2_LEGAL,
              product,
              status: AssetStatus.STALE_RATE_DRIFT,
            },
            now,
          ).toISOString();

          await tx
            .update(assets)
            .set({
              status: AssetStatus.STALE_RATE_DRIFT,
              riskScore: Math.max(linkedAsset.riskScore, analysis.riskScore),
              riskTier: RiskTier.TIER_2_LEGAL,
              slaDueAt: driftSlaDueAt,
              slaPausedAt: null,
              cleanPassBadge: null,
              updatedAt: nowIso,
            })
            .where(
              and(
                eq(assets.workspaceId, workspaceId),
                eq(assets.id, linkedAsset.id),
              ),
            );
        }

        savedDriftDto = mapDriftEventRowToDTO(
          driftRow,
          new Map([[linkedAsset.id, linkedAsset]]),
          partner ? new Map([[partner.id, partner]]) : undefined,
        );
      } else if (!drifted && linkedAsset) {
        // Verified clean live scan resolves any lingering open drift alerts on this placement
        await tx
          .update(driftEvents)
          .set({
            status: DriftStatus.RESOLVED,
            resolvedAt: nowIso,
          })
          .where(
            and(
              eq(driftEvents.workspaceId, workspaceId),
              eq(driftEvents.assetId, linkedAsset.id),
              inArray(driftEvents.status, [
                DriftStatus.OPEN,
                DriftStatus.REMEDIATION_SENT,
              ]),
            ),
          );
      }

      // Recompute partner compliance health score
      if (partner) {
        const thirtyDaysAgoMs = now.getTime() - 30 * 24 * 60 * 60 * 1000;
        const [partnerDrifts, allFindings] = await Promise.all([
          tx
            .select()
            .from(driftEvents)
            .where(
              and(
                eq(driftEvents.workspaceId, workspaceId),
                eq(driftEvents.affiliatePartnerId, partner.id),
              ),
            ),
          tx
            .select()
            .from(findings)
            .where(eq(findings.workspaceId, workspaceId)),
        ]);

        const partnerAssetIds = new Set(partnerAssets.map((a) => a.id));
        const openDrifts = partnerDrifts.filter(
          (d) =>
            d.status === DriftStatus.OPEN ||
            d.status === DriftStatus.REMEDIATION_SENT,
        ).length;

        const recentOpenDbFindings = allFindings.filter((f) => {
          if (!partnerAssetIds.has(f.assetId)) return false;
          if (f.status !== FindingStatus.OPEN) return false;
          const ts = new Date(f.createdAt).getTime();
          return Number.isNaN(ts) || ts >= thirtyDaysAgoMs;
        });

        // Deduplicate by ruleId across stored open findings + fresh live crawl findings
        const critRuleIds = new Set<string>();
        const highRuleIds = new Set<string>();

        for (const f of recentOpenDbFindings) {
          if (f.severity === Severity.CRITICAL) critRuleIds.add(f.ruleId);
          if (f.severity === Severity.HIGH) highRuleIds.add(f.ruleId);
        }
        for (const f of analysis.findings) {
          if (f.severity === Severity.CRITICAL) critRuleIds.add(f.ruleId);
          if (f.severity === Severity.HIGH) highRuleIds.add(f.ruleId);
        }

        const hasCloakingFlag =
          cloakingDetected ||
          partnerDrifts.some(
            (d) =>
              d.driftType === DriftType.CLOAKED_MARKUP &&
              (d.status === DriftStatus.OPEN ||
                d.status === DriftStatus.REMEDIATION_SENT),
          );

        const health = computePartnerHealthScore({
          openDriftCount: openDrifts,
          crit30d: critRuleIds.size,
          high30d: highRuleIds.size,
          hasCloaking: hasCloakingFlag,
        });

        await tx
          .update(affiliatePartners)
          .set({
            lastScannedAt: nowIso,
            activeDriftCount: openDrifts,
            hasCloakingFlag,
            complianceScore: health.complianceScore,
            riskRating: health.riskRating,
            updatedAt: nowIso,
          })
          .where(
            and(
              eq(affiliatePartners.workspaceId, workspaceId),
              eq(affiliatePartners.id, partner.id),
            ),
          );
      }

      // Append SHA-256 hash-chained audit event
      await appendAuditEvent(tx, workspaceId, {
        eventType: drifted
          ? AuditEventType.DRIFT_DETECTED
          : AuditEventType.AFFILIATE_RESCANNED,
        actorName,
        actorRole,
        entityType: savedDriftDto
          ? 'DRIFT_EVENT'
          : partner
            ? 'AFFILIATE_PARTNER'
            : 'EXTERNAL_URL',
        entityId: savedDriftDto?.id ?? partner?.id ?? finalUrl,
        assetId: linkedAsset?.id ?? null,
        summary,
        payload: {
          fetchMode,
          url: finalUrl,
          partnerId: partner?.id ?? null,
          partnerName: partner?.name ?? null,
          contentHash,
          drifted,
          cloakingDetected,
          findingsCount: analysis.findings.length,
          ruleIds: analysis.findings.map((f) => f.ruleId),
          engineMode: analysis.engineMode,
          driftEventId: savedDriftDto?.id ?? null,
        },
        createdAt: nowIso,
      });
    });

    return applyCookie(
      NextResponse.json({
        fetchMode,
        url: finalUrl,
        contentHash,
        drifted,
        cloakingDetected,
        findingsCount: analysis.findings.length,
        findings: analysis.findings,
        securityTelemetry: analysis.securityTelemetry,
        driftEvent: savedDriftDto,
        summary,
        engineMode: analysis.engineMode,
      }),
    );
  } catch (err) {
    console.error('[POST /api/affiliates/rescan] error:', err);
    return NextResponse.json(
      { error: 'Failed to execute live affiliate URL scan.' },
      { status: 500 },
    );
  }
}
