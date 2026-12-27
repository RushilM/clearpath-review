import crypto from 'node:crypto';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import {
  pickLeastLoadedReviewer,
  recomputeAffiliatePartnerHealth,
} from '@/app/api/assets/_helpers';
import { appendAuditEvent } from '@/lib/db/audit';
import { db } from '@/lib/db/client';
import {
  affiliatePartners,
  assets,
  assetVersions,
  comments,
  driftEvents,
  findings,
  reviewers,
} from '@/lib/db/schema';
import { resolveWorkspaceForRequest } from '@/lib/db/workspace';
import {
  ActorRole,
  AssetStatus,
  AuditEventType,
  Channel,
  ContentFormat,
  DriftStatus,
  FindingStatus,
  Product,
  RiskTier,
} from '@/lib/domain/enums';
import { computeSlaDueAt } from '@/lib/domain/state-machine';
import {
  PartnerSubmitCopySchema,
  type AssetMetadata,
} from '@/lib/domain/types';
import { runComplianceAnalysis } from '@/lib/engine/analyzer';
import { computeDeltaDiff } from '@/lib/engine/diff';
import { safeJsonParse } from '@/lib/utils';

export const runtime = 'nodejs';
export const maxDuration = 30;

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  try {
    const { workspaceId, applyCookie } =
      await resolveWorkspaceForRequest(request);
    const { token } = await context.params;
    const trimmedToken = token.trim();

    const [partner] = await db
      .select()
      .from(affiliatePartners)
      .where(
        and(
          eq(affiliatePartners.workspaceId, workspaceId),
          eq(affiliatePartners.portalToken, trimmedToken),
        ),
      )
      .limit(1);

    if (!partner) {
      return applyCookie(
        NextResponse.json(
          { error: 'Invalid or expired partner compliance portal token.' },
          { status: 404 },
        ),
      );
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = PartnerSubmitCopySchema.safeParse(rawBody);
    if (!parsed.success) {
      return applyCookie(
        NextResponse.json(
          {
            error: 'Invalid submission payload.',
            details: parsed.error.flatten(),
          },
          { status: 400 },
        ),
      );
    }

    const { assetId, updatedCopy, submittedByEmail, note } = parsed.data;

    // Verify target asset exists in workspace AND strictly belongs to this partner!
    const [asset] = await db
      .select()
      .from(assets)
      .where(and(eq(assets.workspaceId, workspaceId), eq(assets.id, assetId)))
      .limit(1);

    if (!asset) {
      return applyCookie(
        NextResponse.json(
          { error: `Placement asset "${assetId}" not found.` },
          { status: 404 },
        ),
      );
    }

    if (asset.affiliatePartnerId !== partner.id) {
      return applyCookie(
        NextResponse.json(
          {
            error:
              'Forbidden: this scoped partner token cannot submit revisions for another placement.',
          },
          { status: 403 },
        ),
      );
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const isHtml =
      /<\/?(?:html|head|body|div|span|p|section|article|header|footer|table|tr|td|a|h[1-6]|style)\b/i.test(
        updatedCopy,
      );
    const contentFormat = isHtml ? ContentFormat.HTML : ContentFormat.PLAIN_TEXT;
    const metadata = safeJsonParse<AssetMetadata>(asset.metadataJson, {});

    // Run full 5-stage analysis outside DB write lock
    const analysis = await runComplianceAnalysis({
      mode: 'full',
      product: asset.product as Product,
      channel: asset.channel as Channel,
      contentFormat,
      rawContent: updatedCopy,
      metadata,
      channelFields: metadata.channelFields ?? null,
      affiliatePartner: partner,
      assetId: asset.id,
      expiresAt: asset.expiresAt,
      db,
      workspaceId,
      cookieInput: request,
      now,
    });

    const nextStatus: AssetStatus =
      analysis.riskTier === RiskTier.TIER_2_LEGAL
        ? AssetStatus.ESCALATED_LEGAL
        : AssetStatus.IN_REVIEW;

    const slaDueAt = computeSlaDueAt(
      {
        riskTier: analysis.riskTier,
        product: asset.product as Product,
        status: nextStatus,
      },
      now,
    ).toISOString();

    const cleanedEmail = submittedByEmail?.trim() || null;
    const submitterLabel = cleanedEmail
      ? `${partner.name} (${cleanedEmail})`
      : partner.name;

    const newVersionId = `ver_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
    const newRuleIds = new Set(analysis.findings.map((f) => f.ruleId));
    const hasRateOrCloakBlocker =
      newRuleIds.has('RATE-DRIFT-01') || newRuleIds.has('SEC-CLOAK-01');
    const shouldResolveDrift =
      analysis.findings.length === 0 || !hasRateOrCloakBlocker;

    let newVersionNumber = 2;
    let driftResolved = false;
    let resolvedDriftIds: string[] = [];
    let resolvedFindingRuleIds: string[] = [];

    await db.transaction(async (tx) => {
      // Read existing versions inside the write transaction to prevent concurrent version collisions
      const existingVersions = await tx
        .select()
        .from(assetVersions)
        .where(
          and(
            eq(assetVersions.workspaceId, workspaceId),
            eq(assetVersions.assetId, asset.id),
          ),
        )
        .orderBy(desc(assetVersions.versionNumber));

      const prevVersion = existingVersions[0] ?? null;
      newVersionNumber = (prevVersion?.versionNumber ?? 0) + 1;

      const deltaDiff = prevVersion
        ? computeDeltaDiff(prevVersion.canonicalText, analysis.canonicalText, {
            fromVersionNumber: prevVersion.versionNumber,
            toVersionNumber: newVersionNumber,
          })
        : null;

      // 1. Insert strictly immutable v(n+1)
      await tx.insert(assetVersions).values({
        workspaceId,
        id: newVersionId,
        assetId: asset.id,
        versionNumber: newVersionNumber,
        rawContent: updatedCopy,
        canonicalText: analysis.canonicalText,
        contentFormat,
        contentSha256: analysis.contentSha256,
        extractedClaimsJson: JSON.stringify(analysis.extractedClaims),
        engineMode: analysis.engineMode,
        riskScore: analysis.riskScore,
        riskTier: analysis.riskTier,
        rateCardSnapshotJson: analysis.rateCardUsed
          ? JSON.stringify(analysis.rateCardUsed)
          : null,
        deltaSummaryJson: deltaDiff ? JSON.stringify(deltaDiff) : null,
        securityTelemetryJson: JSON.stringify(analysis.securityTelemetry),
        submittedBy: submitterLabel,
        createdAt: nowIso,
      });

      // 2. Mark prior version's OPEN findings that no longer fire as RESOLVED
      if (prevVersion) {
        const prevOpenFindings = await tx
          .select()
          .from(findings)
          .where(
            and(
              eq(findings.workspaceId, workspaceId),
              eq(findings.assetVersionId, prevVersion.id),
              eq(findings.status, FindingStatus.OPEN),
            ),
          );

        const resolvedIds = prevOpenFindings
          .filter((f) => !newRuleIds.has(f.ruleId))
          .map((f) => f.id);
        resolvedFindingRuleIds = prevOpenFindings
          .filter((f) => !newRuleIds.has(f.ruleId))
          .map((f) => f.ruleId);

        if (resolvedIds.length > 0) {
          await tx
            .update(findings)
            .set({ status: FindingStatus.RESOLVED })
            .where(
              and(
                eq(findings.workspaceId, workspaceId),
                inArray(findings.id, resolvedIds),
              ),
            );
        }
      }

      // 3. Insert deduplicated findings for v(n+1)
      for (const finding of analysis.findings) {
        const findingId = `fnd_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
        await tx
          .insert(findings)
          .values({
            workspaceId,
            id: findingId,
            assetId: asset.id,
            assetVersionId: newVersionId,
            ruleId: finding.ruleId,
            source: finding.source,
            severity: finding.severity,
            title: finding.title,
            explanation: finding.explanation,
            statutoryCitation: finding.statutoryCitation,
            exactQuote: finding.exactQuote ?? null,
            spanStart: finding.spanStart ?? null,
            spanEnd: finding.spanEnd ?? null,
            suggestedRewrite: finding.suggestedRewrite ?? null,
            recommendedDisclosureId: finding.recommendedDisclosureId ?? null,
            quarantinedPayload: finding.quarantinedPayload ?? null,
            status: FindingStatus.OPEN,
            dismissRationaleCode: null,
            dismissRationaleNote: null,
            dismissedBy: null,
            dismissedByRole: null,
            dismissedAt: null,
            createdAt: nowIso,
          })
          .onConflictDoNothing();
      }

      // 4. Ensure Legal escalation routes to a Legal Approver (e.g. REV-ELENA)
      let nextAssignedTo = asset.assignedTo;
      const currentAssignee = asset.assignedTo
        ? (
            await tx
              .select()
              .from(reviewers)
              .where(
                and(
                  eq(reviewers.workspaceId, workspaceId),
                  eq(reviewers.id, asset.assignedTo),
                ),
              )
              .limit(1)
          )[0] ?? null
        : null;

      const needsReassignment =
        !currentAssignee ||
        currentAssignee.isOoo ||
        (analysis.riskTier === RiskTier.TIER_2_LEGAL &&
          currentAssignee.role !== ActorRole.LEGAL_APPROVER);

      if (needsReassignment) {
        const picked = await pickLeastLoadedReviewer(
          tx,
          workspaceId,
          analysis.riskTier,
        );
        if (picked) {
          nextAssignedTo = picked.id;
        }
      }

      // 5. Update asset pointer, status, risk tier, assignee & revision count
      await tx
        .update(assets)
        .set({
          currentVersionId: newVersionId,
          contentFormat,
          status: nextStatus,
          riskScore: analysis.riskScore,
          riskTier: analysis.riskTier,
          assignedTo: nextAssignedTo,
          cleanPassBadge: analysis.cleanPassBadge,
          slaDueAt,
          slaPausedAt: null,
          revisionCount: asset.revisionCount + 1,
          firstPassApproved: false,
          qaAuditSample: analysis.qaAuditSample,
          updatedAt: nowIso,
        })
        .where(
          and(eq(assets.workspaceId, workspaceId), eq(assets.id, asset.id)),
        );

      // 6. Close linked open drift alerts & refresh partner health when drift/cloaking clears
      if (shouldResolveDrift) {
        const openDrifts = await tx
          .select({ id: driftEvents.id })
          .from(driftEvents)
          .where(
            and(
              eq(driftEvents.workspaceId, workspaceId),
              eq(driftEvents.assetId, asset.id),
              inArray(driftEvents.status, [
                DriftStatus.OPEN,
                DriftStatus.REMEDIATION_SENT,
              ]),
            ),
          );

        if (openDrifts.length > 0) {
          resolvedDriftIds = openDrifts.map((d) => d.id);
          driftResolved = true;
          await tx
            .update(driftEvents)
            .set({
              status: DriftStatus.RESOLVED,
              resolvedAt: nowIso,
            })
            .where(
              and(
                eq(driftEvents.workspaceId, workspaceId),
                inArray(driftEvents.id, resolvedDriftIds),
              ),
            );
        }
      }

      await recomputeAffiliatePartnerHealth(tx, workspaceId, partner.id, now);

      // 7. Optional partner remediation note as workbench comment
      if (note && note.length > 0) {
        await tx.insert(comments).values({
          workspaceId,
          id: `cmt_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`,
          assetId: asset.id,
          assetVersionId: newVersionId,
          authorName: submitterLabel,
          authorRole: ActorRole.AFFILIATE_OPS,
          body: `[Partner Portal Remediation Note] ${note}`,
          spanStart: null,
          spanEnd: null,
          quotedText: null,
          isResolved: false,
          resolvedBy: null,
          resolvedAt: null,
          createdAt: nowIso,
        });
      }

      // 8. Append immutable SHA-256 audit event
      await appendAuditEvent(tx, workspaceId, {
        eventType: AuditEventType.PARTNER_PORTAL_SUBMISSION,
        actorName: submitterLabel,
        actorRole: ActorRole.AFFILIATE_OPS,
        entityType: 'ASSET_VERSION',
        entityId: newVersionId,
        assetId: asset.id,
        summary: `${partner.name} submitted remediated ${asset.assetCode} v${newVersionNumber} via scoped Partner Portal (Risk ${analysis.riskScore}/100 · ${nextStatus}${driftResolved ? ` · resolved ${resolvedDriftIds.length} drift alert(s)` : ''})`,
        payload: {
          partnerId: partner.id,
          partnerName: partner.name,
          submittedByEmail: cleanedEmail,
          assetId: asset.id,
          assetCode: asset.assetCode,
          versionId: newVersionId,
          versionNumber: newVersionNumber,
          contentSha256: analysis.contentSha256,
          riskScore: analysis.riskScore,
          riskTier: analysis.riskTier,
          routedStatus: nextStatus,
          findingsCount: analysis.findings.length,
          resolvedFindingRuleIds,
          driftResolved,
          resolvedDriftIds,
          note: note ?? null,
        },
        createdAt: nowIso,
      });
    });

    return applyCookie(
      NextResponse.json(
        {
          assetId: asset.id,
          assetCode: asset.assetCode,
          newVersionNumber,
          versionNumber: newVersionNumber,
          versionId: newVersionId,
          contentSha256: analysis.contentSha256,
          riskScore: analysis.riskScore,
          riskTier: analysis.riskTier,
          status: nextStatus,
          findingsCount: analysis.findings.length,
          driftResolved,
          resolvedDriftCount: resolvedDriftIds.length,
          resolvedFindingRuleIds,
          submittedAt: nowIso,
        },
        { status: 201 },
      ),
    );
  } catch (err) {
    console.error('[POST /api/partner/[token]/submit] error:', err);
    return NextResponse.json(
      { error: 'Failed to submit partner placement update.' },
      { status: 500 },
    );
  }
}
