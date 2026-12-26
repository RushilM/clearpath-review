import { and, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  ActorRoleSchema,
  AssetStatus,
  AuditEventType,
  ChannelSchema,
  ContentFormatSchema,
  ProductSchema,
  RiskTier,
} from '@/lib/domain/enums';
import { computeSlaDueAt } from '@/lib/domain/state-machine';
import {
  AssetMetadataSchema,
  ChannelFieldsSchema,
  type AssetMetadata,
} from '@/lib/domain/types';
import { appendAuditEvent } from '@/lib/db/audit';
import { db } from '@/lib/db/client';
import { affiliatePartners, assetVersions, assets } from '@/lib/db/schema';
import { resolveWorkspaceForRequest } from '@/lib/db/workspace';
import { runComplianceAnalysis } from '@/lib/engine/analyzer';
import {
  addDaysIso,
  formatAssetCode,
  getNextAssetSequenceNumber,
  insertDraftFindings,
  jsonError,
  loadAssetSummaryById,
  loadWorkspaceAssetSummaries,
  parseJsonBody,
  pickLeastLoadedReviewer,
} from '@/app/api/assets/_helpers';

export const runtime = 'nodejs';

const CreateAssetRequestSchema = z.object({
  title: z.string().trim().min(1, 'Asset title is required.').max(240),
  product: ProductSchema,
  channel: ChannelSchema,
  contentFormat: ContentFormatSchema.default('PLAIN_TEXT'),
  rawContent: z.string().trim().min(1, 'Marketing copy is required.'),
  affiliatePartnerId: z.string().nullable().optional(),
  expiresAt: z.string().nullable().optional(),
  actorName: z.string().trim().min(1).default('Alex Rivera'),
  actorRole: ActorRoleSchema.default('MARKETER'),
  metadata: AssetMetadataSchema.optional(),
  channelFields: ChannelFieldsSchema.optional(),
  analysisMode: z.enum(['preflight', 'full']).optional().default('preflight'),
});

function parseOptionalIsoDate(raw: string | null | undefined): string | null {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? `${trimmed}T23:59:59.000Z`
    : trimmed;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

export async function GET(request: Request) {
  try {
    const { workspaceId, applyCookie } = await resolveWorkspaceForRequest(request);
    const { searchParams } = new URL(request.url);

    const list = await loadWorkspaceAssetSummaries(db, workspaceId, {
      product: searchParams.get('product'),
      channel: searchParams.get('channel'),
      status: searchParams.get('status'),
      riskTier: searchParams.get('riskTier'),
      search: searchParams.get('search'),
    });

    return applyCookie(NextResponse.json({ assets: list }, { status: 200 }));
  } catch (err) {
    console.error('[GET /api/assets] unexpected error:', err);
    return jsonError(
      500,
      'Failed to load review queue assets.',
      err instanceof Error ? err.message : undefined,
    );
  }
}

export async function POST(request: Request) {
  try {
    const { workspaceId, applyCookie } = await resolveWorkspaceForRequest(request);

    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) {
      return applyCookie(parsedBody.response);
    }

    const validation = CreateAssetRequestSchema.safeParse(parsedBody.data);
    if (!validation.success) {
      return applyCookie(
        jsonError(
          400,
          'Invalid asset submission payload.',
          validation.error.flatten(),
        ),
      );
    }

    const input = validation.data;
    const now = new Date();
    const nowIso = now.toISOString();

    const cleanedPartnerId =
      input.affiliatePartnerId && input.affiliatePartnerId.trim().length > 0
        ? input.affiliatePartnerId.trim()
        : null;

    let partnerRow = null;
    if (cleanedPartnerId) {
      const [foundPartner] = await db
        .select()
        .from(affiliatePartners)
        .where(
          and(
            eq(affiliatePartners.workspaceId, workspaceId),
            eq(affiliatePartners.id, cleanedPartnerId),
          ),
        )
        .limit(1);

      if (!foundPartner) {
        return applyCookie(
          jsonError(
            400,
            `Affiliate partner "${cleanedPartnerId}" does not exist in this workspace.`,
          ),
        );
      }
      partnerRow = foundPartner;
    }

    const mergedMetadata: AssetMetadata = {
      ...(input.metadata ?? {}),
      submittedBy: input.metadata?.submittedBy ?? input.actorName,
      channelFields: {
        ...(input.metadata?.channelFields ?? {}),
        ...(input.channelFields ?? {}),
      },
    };

    const resolvedExpiresAt =
      parseOptionalIsoDate(input.expiresAt) ??
      parseOptionalIsoDate(mergedMetadata.offerExpiresAt) ??
      addDaysIso(now, 90);

    const nextSeq = await getNextAssetSequenceNumber(db, workspaceId);
    const assetCode = formatAssetCode(nextSeq);
    const assetId = assetCode;
    const versionId = `VER-${assetCode}-V1`;

    const analysis = await runComplianceAnalysis({
      mode: input.analysisMode,
      product: input.product,
      channel: input.channel,
      contentFormat: input.contentFormat,
      rawContent: input.rawContent,
      metadata: mergedMetadata,
      channelFields: mergedMetadata.channelFields ?? null,
      assetId,
      expiresAt: resolvedExpiresAt,
      affiliatePartner: partnerRow,
      affiliatePartnerId: partnerRow?.id ?? null,
      db,
      workspaceId,
      cookieInput: request.headers.get('cookie'),
      now,
    });

    const initialStatus =
      analysis.riskTier === RiskTier.TIER_2_LEGAL
        ? AssetStatus.ESCALATED_LEGAL
        : AssetStatus.IN_REVIEW;

    const assignedReviewer = await pickLeastLoadedReviewer(
      db,
      workspaceId,
      analysis.riskTier,
    );

    const slaDueAt = computeSlaDueAt(
      {
        riskTier: analysis.riskTier,
        product: input.product,
        status: initialStatus,
      },
      now,
    ).toISOString();

    await db.transaction(async (tx) => {
      await tx.insert(assets).values({
        workspaceId,
        id: assetId,
        assetCode,
        title: input.title,
        product: input.product,
        channel: input.channel,
        contentFormat: input.contentFormat,
        status: initialStatus,
        riskScore: analysis.riskScore,
        riskTier: analysis.riskTier,
        affiliatePartnerId: partnerRow?.id ?? null,
        assignedTo: assignedReviewer?.id ?? null,
        currentVersionId: versionId,
        approvedVersionId: null,
        cleanPassBadge: analysis.cleanPassBadge,
        slaDueAt,
        slaPausedAt: null,
        expiresAt: resolvedExpiresAt,
        submittedAt: nowIso,
        approvedAt: null,
        approvedBy: null,
        firstPassApproved: false,
        revisionCount: 0,
        qaAuditSample: analysis.qaAuditSample,
        metadataJson: JSON.stringify(mergedMetadata),
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      await tx.insert(assetVersions).values({
        workspaceId,
        id: versionId,
        assetId,
        versionNumber: 1,
        rawContent: input.rawContent,
        canonicalText: analysis.canonicalText,
        contentFormat: input.contentFormat,
        contentSha256: analysis.contentSha256,
        extractedClaimsJson: JSON.stringify(analysis.extractedClaims),
        engineMode: analysis.engineMode,
        riskScore: analysis.riskScore,
        riskTier: analysis.riskTier,
        rateCardSnapshotJson: analysis.rateCardUsed
          ? JSON.stringify(analysis.rateCardUsed)
          : null,
        deltaSummaryJson: null,
        securityTelemetryJson: JSON.stringify(analysis.securityTelemetry),
        submittedBy: input.actorName,
        createdAt: nowIso,
      });

      await insertDraftFindings(
        tx,
        workspaceId,
        assetId,
        versionId,
        analysis.findings,
        nowIso,
      );

      await appendAuditEvent(tx, workspaceId, {
        eventType: AuditEventType.ASSET_CREATED,
        actorName: input.actorName,
        actorRole: input.actorRole,
        entityType: 'asset',
        entityId: assetId,
        assetId,
        summary: `Created ${assetCode} (${input.title}) and routed to ${initialStatus} (${analysis.riskTier}, assigned to ${assignedReviewer?.name ?? 'Unassigned'}).`,
        payload: {
          assetCode,
          versionId,
          product: input.product,
          channel: input.channel,
          contentFormat: input.contentFormat,
          affiliatePartnerId: partnerRow?.id ?? null,
          assignedTo: assignedReviewer?.id ?? null,
          initialStatus,
          slaDueAt,
          submissionType: mergedMetadata.submissionType ?? 'INTERNAL',
        },
        createdAt: nowIso,
      });

      await appendAuditEvent(tx, workspaceId, {
        eventType: AuditEventType.ASSET_ANALYZED,
        actorName: input.actorName,
        actorRole: input.actorRole,
        entityType: 'asset_version',
        entityId: versionId,
        assetId,
        summary: `Completed ${analysis.engineMode} compliance scan on ${assetCode} v1: ${analysis.findings.length} finding(s), Risk Score ${analysis.riskScore}/100 (${analysis.riskTier}).`,
        payload: {
          assetCode,
          versionId,
          versionNumber: 1,
          engineMode: analysis.engineMode,
          contentSha256: analysis.contentSha256,
          riskScore: analysis.riskScore,
          riskTier: analysis.riskTier,
          findingCount: analysis.findings.length,
          ruleIds: analysis.findings.map((f) => f.ruleId),
          cleanPassBadge: analysis.cleanPassBadge,
          rateCardId: analysis.rateCardUsed?.id ?? null,
          rateCardVersion: analysis.rateCardUsed?.version ?? null,
        },
      });
    });

    const summary = await loadAssetSummaryById(db, workspaceId, assetId);
    return applyCookie(
      NextResponse.json(
        {
          asset: summary,
          id: assetId,
          assetCode,
        },
        { status: 201 },
      ),
    );
  } catch (err) {
    console.error('[POST /api/assets] unexpected error:', err);
    return jsonError(
      500,
      'Failed to create marketing compliance asset.',
      err instanceof Error ? err.message : undefined,
    );
  }
}
