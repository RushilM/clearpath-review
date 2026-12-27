import { and, asc, eq, inArray } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  ActorRole,
  ActorRoleSchema,
  AssetStatus,
  AuditEventType,
  ContentFormatSchema,
  FindingStatus,
  RiskTier,
  type Channel,
  type ContentFormat,
  type Product,
} from '@/lib/domain/enums';
import { computeSlaDueAt } from '@/lib/domain/state-machine';
import {
  AssetMetadataSchema,
  ChannelFieldsSchema,
  MAX_RAW_CONTENT_CHARS,
  type AssetMetadata,
  type DeltaDiffResult,
} from '@/lib/domain/types';
import { appendAuditEvent } from '@/lib/db/audit';
import { db } from '@/lib/db/client';
import {
  affiliatePartners,
  assetVersions,
  assets,
  findings,
  reviewers,
  type AssetVersionRow,
} from '@/lib/db/schema';
import { resolveWorkspaceForRequest } from '@/lib/db/workspace';
import { runComplianceAnalysis } from '@/lib/engine/analyzer';
import { computeDeltaDiff } from '@/lib/engine/diff';
import { safeJsonParse } from '@/lib/utils';
import {
  findAssetByIdOrCode,
  insertDraftFindings,
  jsonError,
  loadAssetSummaryById,
  mapAssetVersionRowToDTO,
  parseJsonBody,
  pickLeastLoadedReviewer,
} from '@/app/api/assets/_helpers';

export const runtime = 'nodejs';
export const maxDuration = 30;

const CreateVersionRequestSchema = z.object({
  rawContent: z
    .string()
    .trim()
    .min(1, 'Updated copy content is required.')
    .max(
      MAX_RAW_CONTENT_CHARS,
      `Updated copy exceeds ${MAX_RAW_CONTENT_CHARS.toLocaleString('en-US')}-character limit.`,
    ),
  contentFormat: ContentFormatSchema.optional(),
  submittedBy: z.string().trim().min(1).default('Alex Rivera'),
  actorRole: ActorRoleSchema.default('MARKETER'),
  channelFields: ChannelFieldsSchema.optional(),
  metadata: AssetMetadataSchema.optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id: rawId } = await context.params;
    const { workspaceId, applyCookie } = await resolveWorkspaceForRequest(request);

    const decodedId = decodeURIComponent(rawId);
    const assetRow = await findAssetByIdOrCode(db, workspaceId, decodedId);

    if (!assetRow) {
      return applyCookie(
        jsonError(404, `Asset "${decodedId}" was not found in this workspace.`),
      );
    }

    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) {
      return applyCookie(parsedBody.response);
    }

    const validation = CreateVersionRequestSchema.safeParse(parsedBody.data);
    if (!validation.success) {
      return applyCookie(
        jsonError(
          400,
          'Invalid version submission payload.',
          validation.error.flatten(),
        ),
      );
    }

    const input = validation.data;
    const now = new Date();
    const nowIso = now.toISOString();

    const [partnerRows, currentAssigneeRows] = await Promise.all([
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
      assetRow.assignedTo
        ? db
            .select()
            .from(reviewers)
            .where(
              and(
                eq(reviewers.workspaceId, workspaceId),
                eq(reviewers.id, assetRow.assignedTo),
              ),
            )
            .limit(1)
        : Promise.resolve([]),
    ]);

    const nextFormat: ContentFormat =
      input.contentFormat ?? (assetRow.contentFormat as ContentFormat);

    const existingMeta = safeJsonParse<AssetMetadata>(assetRow.metadataJson, {});
    const mergedMetadata: AssetMetadata = {
      ...existingMeta,
      ...(input.metadata ?? {}),
      channelFields: {
        ...(existingMeta.channelFields ?? {}),
        ...(input.metadata?.channelFields ?? {}),
        ...(input.channelFields ?? {}),
      },
    };

    const partnerRow = partnerRows[0] ?? null;

    // Run full deterministic/hybrid compliance analysis outside DB write lock
    const analysis = await runComplianceAnalysis({
      mode: 'full',
      product: assetRow.product as Product,
      channel: assetRow.channel as Channel,
      contentFormat: nextFormat,
      rawContent: input.rawContent,
      metadata: mergedMetadata,
      channelFields: mergedMetadata.channelFields ?? null,
      assetId: assetRow.id,
      expiresAt: assetRow.expiresAt,
      affiliatePartner: partnerRow,
      affiliatePartnerId: partnerRow?.id ?? null,
      db,
      workspaceId,
      cookieInput: request.headers.get('cookie'),
      now,
    });

    const nextStatus =
      analysis.riskTier === RiskTier.TIER_2_LEGAL
        ? AssetStatus.ESCALATED_LEGAL
        : AssetStatus.IN_REVIEW;

    // Resume paused SLA clock or compute fresh SLA due timestamp for the new routing tier
    let nextSlaDueAt: string;
    if (
      assetRow.status === AssetStatus.CHANGES_REQUESTED &&
      assetRow.slaPausedAt &&
      assetRow.slaDueAt &&
      assetRow.riskTier === analysis.riskTier
    ) {
      const pausedMs =
        now.getTime() - new Date(assetRow.slaPausedAt).getTime();
      const shiftedMs =
        new Date(assetRow.slaDueAt).getTime() + Math.max(0, pausedMs);
      nextSlaDueAt = new Date(shiftedMs).toISOString();
    } else {
      nextSlaDueAt = computeSlaDueAt(
        {
          riskTier: analysis.riskTier,
          product: assetRow.product as Product,
          status: nextStatus,
        },
        now,
      ).toISOString();
    }

    const currentAssignee = currentAssigneeRows[0] ?? null;
    const needsReassignment =
      !currentAssignee ||
      currentAssignee.isOoo ||
      (analysis.riskTier === RiskTier.TIER_2_LEGAL &&
        currentAssignee.role !== ActorRole.LEGAL_APPROVER);

    let createdVersionRow: AssetVersionRow | null = null;
    let createdDeltaDiff: DeltaDiffResult | null = null;

    await db.transaction(async (tx) => {
      // Read existing versions inside the write transaction to prevent concurrent version collisions
      const existingVersions = await tx
        .select()
        .from(assetVersions)
        .where(
          and(
            eq(assetVersions.workspaceId, workspaceId),
            eq(assetVersions.assetId, assetRow.id),
          ),
        )
        .orderBy(asc(assetVersions.versionNumber));

      const prevVersion = existingVersions[existingVersions.length - 1] ?? null;
      const nextVersionNumber = (prevVersion?.versionNumber ?? 0) + 1;
      const newVersionId = `VER-${assetRow.assetCode}-V${nextVersionNumber}`;

      const deltaDiff: DeltaDiffResult | null = prevVersion
        ? computeDeltaDiff(prevVersion.canonicalText, analysis.canonicalText, {
            fromVersionNumber: prevVersion.versionNumber,
            toVersionNumber: nextVersionNumber,
          })
        : null;
      createdDeltaDiff = deltaDiff;

      const newFindingRuleIds = new Set(analysis.findings.map((f) => f.ruleId));
      const prevOpenFindings = prevVersion
        ? await tx
            .select()
            .from(findings)
            .where(
              and(
                eq(findings.workspaceId, workspaceId),
                eq(findings.assetVersionId, prevVersion.id),
                eq(findings.status, FindingStatus.OPEN),
              ),
            )
        : [];

      const resolvedFindingIds = prevOpenFindings
        .filter((f) => !newFindingRuleIds.has(f.ruleId))
        .map((f) => f.id);
      const resolvedByEditRuleIds = prevOpenFindings
        .filter((f) => !newFindingRuleIds.has(f.ruleId))
        .map((f) => f.ruleId);

      const assignedReviewer = needsReassignment
        ? await pickLeastLoadedReviewer(tx, workspaceId, analysis.riskTier)
        : currentAssignee;

      const newVersionRow: AssetVersionRow = {
        workspaceId,
        id: newVersionId,
        assetId: assetRow.id,
        versionNumber: nextVersionNumber,
        rawContent: input.rawContent,
        canonicalText: analysis.canonicalText,
        contentFormat: nextFormat,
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
        submittedBy: input.submittedBy,
        createdAt: nowIso,
      };
      createdVersionRow = newVersionRow;

      await tx.insert(assetVersions).values(newVersionRow);

      if (resolvedFindingIds.length > 0) {
        await tx
          .update(findings)
          .set({
            status: FindingStatus.RESOLVED,
          })
          .where(
            and(
              eq(findings.workspaceId, workspaceId),
              inArray(findings.id, resolvedFindingIds),
            ),
          );
      }

      await insertDraftFindings(
        tx,
        workspaceId,
        assetRow.id,
        newVersionId,
        analysis.findings,
        nowIso,
      );

      await tx
        .update(assets)
        .set({
          currentVersionId: newVersionId,
          contentFormat: nextFormat,
          status: nextStatus,
          riskScore: analysis.riskScore,
          riskTier: analysis.riskTier,
          cleanPassBadge: analysis.cleanPassBadge,
          qaAuditSample: analysis.qaAuditSample,
          revisionCount: assetRow.revisionCount + 1,
          slaDueAt: nextSlaDueAt,
          slaPausedAt: null,
          assignedTo: assignedReviewer?.id ?? assetRow.assignedTo,
          metadataJson: JSON.stringify(mergedMetadata),
          updatedAt: nowIso,
        })
        .where(
          and(eq(assets.workspaceId, workspaceId), eq(assets.id, assetRow.id)),
        );

      await appendAuditEvent(tx, workspaceId, {
        eventType: AuditEventType.ASSET_VERSION_SUBMITTED,
        actorName: input.submittedBy,
        actorRole: input.actorRole,
        entityType: 'asset_version',
        entityId: newVersionId,
        assetId: assetRow.id,
        summary: `Submitted immutable ${assetRow.assetCode} v${nextVersionNumber} (${analysis.findings.length} open finding(s), Risk ${analysis.riskScore}/100, ${resolvedByEditRuleIds.length} prior finding(s) resolved by edit).`,
        payload: {
          assetCode: assetRow.assetCode,
          versionId: newVersionId,
          versionNumber: nextVersionNumber,
          previousVersionId: prevVersion?.id ?? null,
          contentSha256: analysis.contentSha256,
          engineMode: analysis.engineMode,
          riskScore: analysis.riskScore,
          riskTier: analysis.riskTier,
          status: nextStatus,
          resolvedByEditRuleIds,
          resolvedStatusReason: 'RESOLVED_BY_EDIT',
          remainingRuleIds: analysis.findings.map((f) => f.ruleId),
          deltaSummary: deltaDiff?.summary ?? null,
        },
        createdAt: nowIso,
      });
    });

    const updatedSummary = await loadAssetSummaryById(
      db,
      workspaceId,
      assetRow.id,
    );

    return applyCookie(
      NextResponse.json(
        {
          version: createdVersionRow
            ? mapAssetVersionRowToDTO(createdVersionRow)
            : null,
          asset: updatedSummary,
          deltaDiff: createdDeltaDiff,
        },
        { status: 201 },
      ),
    );
  } catch (err) {
    console.error('[POST /api/assets/[id]/versions] unexpected error:', err);
    return jsonError(
      500,
      'Failed to submit new immutable asset version.',
      err instanceof Error ? err.message : undefined,
    );
  }
}
