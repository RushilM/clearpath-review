import * as cheerio from 'cheerio';
import { and, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import {
  ActorRole,
  AssetStatus,
  AuditEventType,
  ContentFormat,
  FindingStatus,
  RiskTier,
  Severity,
  type Channel,
  type PartnerRiskRating,
  type Product,
} from '@/lib/domain/enums';
import {
  AnalyzeRequestSchema,
  type AnalyzeResultDTO,
  type AssetMetadata,
  type FindingDTO,
} from '@/lib/domain/types';
import { appendAuditEvent } from '@/lib/db/audit';
import { db } from '@/lib/db/client';
import {
  affiliatePartners,
  assetVersions,
  assets,
  findings,
  reviewers,
  rules,
} from '@/lib/db/schema';
import { resolveWorkspaceForRequest } from '@/lib/db/workspace';
import { runComplianceAnalysis } from '@/lib/engine/analyzer';
import {
  getMockAffiliateMetadata,
  isMockAffiliateSlug,
  renderMockAffiliateHtml,
} from '@/lib/engine/mock-affiliates';
import { computeRiskAndRouting } from '@/lib/engine/scoring';
import { resolveTrustedOrigin } from '@/lib/security/cookies';
import {
  extractFirstPartyMockSlug,
  safeFetchUrl,
  SsrfError,
} from '@/lib/security/ssrf';
import { safeJsonParse } from '@/lib/utils';
import {
  findAssetByIdOrCode,
  jsonError,
  loadAssetSummaryById,
  mapFindingRowToDTO,
  parseJsonBody,
  pickLeastLoadedReviewer,
} from '@/app/api/assets/_helpers';

export const runtime = 'nodejs';
export const maxDuration = 30;

function extractHtmlTitle(html: string, fallbackUrl: string): string {
  try {
    const $ = cheerio.load(html);
    const title = $('title').first().text().replace(/\s+/g, ' ').trim();
    if (title.length > 0) {
      return title.slice(0, 180);
    }
    const h1 = $('h1').first().text().replace(/\s+/g, ' ').trim();
    if (h1.length > 0) {
      return h1.slice(0, 180);
    }
  } catch {
    // Fall back to URL hostname
  }
  try {
    return `Live Scan — ${new URL(fallbackUrl).hostname}`;
  } catch {
    return 'Live URL Scan';
  }
}

export async function POST(request: Request) {
  try {
    const { workspaceId, applyCookie } = await resolveWorkspaceForRequest(request);

    const parsedBody = await parseJsonBody<Record<string, unknown>>(request);
    if (!parsedBody.ok) {
      return applyCookie(parsedBody.response);
    }

    const rawInput: Record<string, unknown> =
      parsedBody.data && typeof parsedBody.data === 'object'
        ? { ...parsedBody.data }
        : {};

    // Accept productCategory alias gracefully for UI callers
    if (
      rawInput.product === undefined &&
      typeof rawInput.productCategory === 'string'
    ) {
      rawInput.product = rawInput.productCategory;
    }

    const requestedPersistAssetId =
      typeof rawInput.persistToAssetId === 'string' &&
      rawInput.persistToAssetId.trim().length > 0
        ? rawInput.persistToAssetId.trim()
        : null;

    // If persisting to an existing asset without explicit rawContent/product/channel,
    // hydrate defaults from the asset's current immutable version before schema check.
    let preloadedAsset: typeof assets.$inferSelect | null = null;
    let preloadedVersion: typeof assetVersions.$inferSelect | null = null;

    if (requestedPersistAssetId) {
      preloadedAsset = await findAssetByIdOrCode(
        db,
        workspaceId,
        requestedPersistAssetId,
      );
      if (!preloadedAsset) {
        return applyCookie(
          jsonError(
            404,
            `Asset "${requestedPersistAssetId}" was not found in this workspace.`,
          ),
        );
      }

      if (preloadedAsset.currentVersionId) {
        const [ver] = await db
          .select()
          .from(assetVersions)
          .where(
            and(
              eq(assetVersions.workspaceId, workspaceId),
              eq(assetVersions.id, preloadedAsset.currentVersionId),
            ),
          )
          .limit(1);
        preloadedVersion = ver ?? null;
      }

      if (preloadedVersion) {
        if (
          typeof rawInput.rawContent !== 'string' ||
          rawInput.rawContent.trim().length === 0
        ) {
          rawInput.rawContent = preloadedVersion.rawContent;
        }
        if (rawInput.product === undefined) {
          rawInput.product = preloadedAsset.product;
        }
        if (rawInput.channel === undefined) {
          rawInput.channel = preloadedAsset.channel;
        }
        if (rawInput.contentFormat === undefined) {
          rawInput.contentFormat = preloadedVersion.contentFormat;
        }
      }
    }

    const validation = AnalyzeRequestSchema.safeParse(rawInput);
    if (!validation.success) {
      return applyCookie(
        jsonError(
          400,
          'Invalid compliance analysis request payload.',
          validation.error.flatten(),
        ),
      );
    }

    const input = validation.data;
    const cookieHeader = request.headers.get('cookie');
    const now = new Date();
    const nowIso = now.toISOString();

    // ------------------------------------------------------------------------
    // Optional Flow A: Live URL Fetch (`sourceUrl`) via SSRF Guard / Mock Short-Circuit
    // ------------------------------------------------------------------------
    let effectiveRawContent = input.rawContent;
    let effectiveContentFormat: ContentFormat = input.contentFormat;
    let effectivePartnerId = input.affiliatePartnerId ?? null;
    let fetchedRawContent: string | undefined;
    let fetchedTitle: string | undefined;
    let fetchedUrl: string | undefined;

    if (input.sourceUrl && input.sourceUrl.trim().length > 0) {
      const targetUrl = input.sourceUrl.trim();
      const trustedOrigin = resolveTrustedOrigin(request);
      const mockSlug = extractFirstPartyMockSlug(targetUrl, trustedOrigin);

      if (mockSlug !== null) {
        if (!isMockAffiliateSlug(mockSlug)) {
          return applyCookie(
            jsonError(
              404,
              `Unknown self-hosted affiliate preview slug "${mockSlug}".`,
              { code: 'UNKNOWN_MOCK_SLUG' },
            ),
          );
        }

        const html = renderMockAffiliateHtml(mockSlug);
        const mockMeta = getMockAffiliateMetadata(mockSlug);
        fetchedRawContent = html;
        fetchedTitle = mockMeta?.pageTitle ?? extractHtmlTitle(html, targetUrl);
        fetchedUrl = `/mock-affiliates/${mockSlug}`;
        effectiveRawContent = html;
        effectiveContentFormat = ContentFormat.HTML;

        if (!effectivePartnerId) {
          const [matchedPartner] = await db
            .select({ id: affiliatePartners.id })
            .from(affiliatePartners)
            .where(
              and(
                eq(affiliatePartners.workspaceId, workspaceId),
                eq(affiliatePartners.slug, mockSlug),
              ),
            )
            .limit(1);
          if (matchedPartner) {
            effectivePartnerId = matchedPartner.id;
          }
        }
      } else {
        try {
          const fetched = await safeFetchUrl(targetUrl);
          fetchedRawContent = fetched.body;
          fetchedTitle = extractHtmlTitle(fetched.body, fetched.finalUrl);
          fetchedUrl = fetched.finalUrl;
          effectiveRawContent = fetched.body;
          effectiveContentFormat =
            fetched.contentType === 'text/plain'
              ? ContentFormat.PLAIN_TEXT
              : ContentFormat.HTML;
        } catch (err) {
          if (err instanceof SsrfError) {
            return applyCookie(
              jsonError(400, err.message, {
                code: err.code,
                blockedBySsrfGuard: true,
              }),
            );
          }
          throw err;
        }
      }
    }

    // ------------------------------------------------------------------------
    // Optional Flow B: Persisted Deep AI Re-Scan (`persistToAssetId` on `mode: 'full'`)
    // ------------------------------------------------------------------------
    if (input.persistToAssetId && input.mode === 'full') {
      const assetRow =
        preloadedAsset ??
        (await findAssetByIdOrCode(db, workspaceId, input.persistToAssetId));

      if (!assetRow) {
        return applyCookie(
          jsonError(
            404,
            `Asset "${input.persistToAssetId}" was not found in this workspace.`,
          ),
        );
      }

      const currentVersion =
        preloadedVersion ??
        (assetRow.currentVersionId
          ? (
              await db
                .select()
                .from(assetVersions)
                .where(
                  and(
                    eq(assetVersions.workspaceId, workspaceId),
                    eq(assetVersions.id, assetRow.currentVersionId),
                  ),
                )
                .limit(1)
            )[0] ?? null
          : null);

      if (!currentVersion) {
        return applyCookie(
          jsonError(
            409,
            `Asset "${assetRow.assetCode}" has no active version to re-scan.`,
          ),
        );
      }

      const [partnerRows, ruleRows] = await Promise.all([
        assetRow.affiliatePartnerId
          ? db
              .select()
              .from(affiliatePartners)
              .where(
                and(
                  eq(affiliatePartners.workspaceId, workspaceId),
                  eq(affiliatePartners.id, assetRow.affiliatePartnerId),
                ),
              )
              .limit(1)
          : Promise.resolve([]),
        db.select().from(rules).where(eq(rules.workspaceId, workspaceId)),
      ]);

      const partnerRow = partnerRows[0] ?? null;
      const assetMeta = safeJsonParse<AssetMetadata>(assetRow.metadataJson, {});

      // Always scan the immutable currentVersion.rawContent so DB content/hash stay consistent
      const result = await runComplianceAnalysis({
        mode: 'full',
        product: assetRow.product as Product,
        channel: assetRow.channel as Channel,
        contentFormat: currentVersion.contentFormat as ContentFormat,
        rawContent: currentVersion.rawContent,
        metadata: assetMeta,
        channelFields: assetMeta.channelFields ?? null,
        assetId: assetRow.id,
        expiresAt: assetRow.expiresAt,
        affiliatePartner: partnerRow,
        affiliatePartnerId: partnerRow?.id ?? null,
        db,
        workspaceId,
        cookieInput: cookieHeader,
        now,
      });

      let persistedFindingRows: Array<typeof findings.$inferSelect> = [];
      let newlyAddedRuleIds: string[] = [];
      let nextRiskScore = result.riskScore;
      let nextRiskTier = result.riskTier;

      await db.transaction(async (tx) => {
        const existingVersionFindings = await tx
          .select()
          .from(findings)
          .where(
            and(
              eq(findings.workspaceId, workspaceId),
              eq(findings.assetVersionId, currentVersion.id),
            ),
          );

        const existingRuleIds = new Set(
          existingVersionFindings.map((f) => f.ruleId),
        );

        // Upsert ONLY net-new grounded findings; never overwrite or downgrade
        // existing deterministic or previously dismissed findings.
        const newFindingsToInsert = result.findings.filter(
          (f) => !existingRuleIds.has(f.ruleId),
        );

        if (newFindingsToInsert.length > 0) {
          newlyAddedRuleIds = newFindingsToInsert.map((f) => f.ruleId);
          for (const f of newFindingsToInsert) {
            await tx
              .insert(findings)
              .values({
                workspaceId,
                id: `FND-${currentVersion.id}-${f.ruleId}`,
                assetId: assetRow.id,
                assetVersionId: currentVersion.id,
                ruleId: f.ruleId,
                source: f.source,
                severity: f.severity,
                title: f.title,
                explanation: f.explanation,
                statutoryCitation: f.statutoryCitation,
                exactQuote: f.exactQuote ?? null,
                spanStart: f.spanStart ?? null,
                spanEnd: f.spanEnd ?? null,
                suggestedRewrite: f.suggestedRewrite ?? null,
                recommendedDisclosureId: f.recommendedDisclosureId ?? null,
                quarantinedPayload: f.quarantinedPayload ?? null,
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
        }

        persistedFindingRows = await tx
          .select()
          .from(findings)
          .where(
            and(
              eq(findings.workspaceId, workspaceId),
              eq(findings.assetVersionId, currentVersion.id),
            ),
          );

        const hasCriticalOverride = persistedFindingRows.some(
          (f) =>
            f.status === FindingStatus.DISMISSED &&
            f.severity === Severity.CRITICAL,
        );

        const routing = computeRiskAndRouting({
          findings: persistedFindingRows.map((f) => ({
            ruleId: f.ruleId,
            severity: f.severity as Severity,
            status: f.status,
          })),
          channel: assetRow.channel as Channel,
          product: assetRow.product as Product,
          affiliateRiskRating:
            (partnerRow?.riskRating as PartnerRiskRating | undefined) ?? null,
          hasCriticalOverride,
          expiresAt: assetRow.expiresAt,
          engineMode: result.engineMode,
          autoApproveBlocked: Boolean(
            result.securityTelemetry.cloakingBlockedTier0,
          ),
          assetId: assetRow.id,
          now,
        });

        nextRiskScore = routing.riskScore;
        nextRiskTier = routing.riskTier;

        // Update version telemetry & engine mode (immutable rawContent/sha256 untouched)
        await tx
          .update(assetVersions)
          .set({
            engineMode: result.engineMode,
            securityTelemetryJson: JSON.stringify(result.securityTelemetry),
            riskScore: nextRiskScore,
            riskTier: nextRiskTier,
          })
          .where(
            and(
              eq(assetVersions.workspaceId, workspaceId),
              eq(assetVersions.id, currentVersion.id),
            ),
          );

        const hasOpenFindings = persistedFindingRows.some(
          (f) => f.status === FindingStatus.OPEN,
        );
        const shouldEscalate =
          nextRiskTier === RiskTier.TIER_2_LEGAL &&
          assetRow.status === AssetStatus.IN_REVIEW;

        let nextAssignedTo = assetRow.assignedTo;
        if (shouldEscalate) {
          const currentAssignee = assetRow.assignedTo
            ? (
                await tx
                  .select()
                  .from(reviewers)
                  .where(
                    and(
                      eq(reviewers.workspaceId, workspaceId),
                      eq(reviewers.id, assetRow.assignedTo),
                    ),
                  )
                  .limit(1)
              )[0] ?? null
            : null;

          if (
            !currentAssignee ||
            currentAssignee.role !== ActorRole.LEGAL_APPROVER
          ) {
            const legalReviewer = await pickLeastLoadedReviewer(
              tx,
              workspaceId,
              RiskTier.TIER_2_LEGAL,
            );
            if (legalReviewer) {
              nextAssignedTo = legalReviewer.id;
            }
          }
        }

        await tx
          .update(assets)
          .set({
            status: shouldEscalate ? AssetStatus.ESCALATED_LEGAL : assetRow.status,
            riskScore: nextRiskScore,
            riskTier: nextRiskTier,
            assignedTo: nextAssignedTo,
            cleanPassBadge: hasOpenFindings ? null : result.cleanPassBadge,
            qaAuditSample: routing.qaAuditSample,
            updatedAt: nowIso,
          })
          .where(
            and(eq(assets.workspaceId, workspaceId), eq(assets.id, assetRow.id)),
          );

        await appendAuditEvent(tx, workspaceId, {
          eventType: AuditEventType.ASSET_ANALYZED,
          actorName: 'ClearPath Hybrid Engine',
          actorRole: ActorRole.SYSTEM,
          entityType: 'asset_version',
          entityId: currentVersion.id,
          assetId: assetRow.id,
          summary: `Completed live ${result.engineMode} re-scan on ${assetRow.assetCode} v${currentVersion.versionNumber}: ${newlyAddedRuleIds.length} net-new finding(s) persisted, Risk ${nextRiskScore}/100 (${nextRiskTier}).`,
          payload: {
            assetCode: assetRow.assetCode,
            versionId: currentVersion.id,
            versionNumber: currentVersion.versionNumber,
            engineMode: result.engineMode,
            llmModelUsed: result.llmModelUsed,
            llmInvoked: result.securityTelemetry.llmInvoked,
            llmQuotedDrops: result.securityTelemetry.llmQuotedDrops,
            newlyAddedRuleIds,
            totalFindingsCount: persistedFindingRows.length,
            riskScore: nextRiskScore,
            riskTier: nextRiskTier,
          },
          createdAt: nowIso,
        });
      });

      const ruleMap = new Map(ruleRows.map((r) => [r.id, r]));
      const persistedFindings: FindingDTO[] = persistedFindingRows.map((f) =>
        mapFindingRowToDTO(f, ruleMap),
      );
      const assetSummary = await loadAssetSummaryById(
        db,
        workspaceId,
        assetRow.id,
      );

      const dto: AnalyzeResultDTO = {
        engineMode: result.engineMode,
        canonicalText: result.canonicalText,
        contentSha256: result.contentSha256,
        extractedClaims: result.extractedClaims,
        findings: result.findings,
        riskScore: nextRiskScore,
        riskTier: nextRiskTier,
        cleanPassBadge: persistedFindings.some(
          (f) => f.status === FindingStatus.OPEN,
        )
          ? null
          : result.cleanPassBadge,
        slaTargetHours: result.slaTargetHours,
        securityTelemetry: result.securityTelemetry,
        rateCardUsed: result.rateCardUsed,
      };

      return applyCookie(
        NextResponse.json(
          {
            ...dto,
            persistedFindings,
            assetSummary,
            analysis: dto,
          },
          { status: 200 },
        ),
      );
    }

    // ------------------------------------------------------------------------
    // Standard Stateless Analysis (Pre-Flight, Draft Full Scan, or Scan Live URL)
    // ------------------------------------------------------------------------
    const result = await runComplianceAnalysis({
      mode: input.mode,
      product: input.product,
      channel: input.channel,
      contentFormat: effectiveContentFormat,
      rawContent: effectiveRawContent,
      metadata: input.metadata ?? null,
      channelFields: input.metadata?.channelFields ?? null,
      affiliatePartnerId: effectivePartnerId,
      db,
      workspaceId,
      cookieInput: cookieHeader,
      now,
    });

    const dto: AnalyzeResultDTO = {
      engineMode: result.engineMode,
      canonicalText: result.canonicalText,
      contentSha256: result.contentSha256,
      extractedClaims: result.extractedClaims,
      findings: result.findings,
      riskScore: result.riskScore,
      riskTier: result.riskTier,
      cleanPassBadge: result.cleanPassBadge,
      slaTargetHours: result.slaTargetHours,
      securityTelemetry: result.securityTelemetry,
      rateCardUsed: result.rateCardUsed,
    };

    return applyCookie(
      NextResponse.json(
        fetchedRawContent !== undefined
          ? {
              ...dto,
              fetchedContent: result.canonicalText,
              fetchedRawContent,
              fetchedTitle: fetchedTitle ?? 'Live URL Scan',
              fetchedUrl,
              analysis: dto,
            }
          : dto,
        { status: 200 },
      ),
    );
  } catch (err) {
    console.error('[POST /api/analyze] unexpected error:', err);
    return jsonError(
      500,
      'Failed to run compliance analysis.',
      err instanceof Error ? err.message : undefined,
    );
  }
}
