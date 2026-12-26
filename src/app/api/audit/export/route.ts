import { asc, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import {
  buildAssetSummaryDTO,
  mapAssetVersionRowToDTO,
  mapDriftEventRowToDTO,
  mapFindingRowToDTO,
} from '@/app/api/assets/_helpers';
import {
  appendAuditEvent,
  mapAuditEventRowToDTO,
  verifyAuditChain,
} from '@/lib/db/audit';
import { db } from '@/lib/db/client';
import {
  affiliatePartners,
  assets,
  assetVersions,
  auditEvents,
  driftEvents,
  findings,
  rateCardEntries,
  reviewers,
  rules,
  type FindingRow,
} from '@/lib/db/schema';
import { resolveWorkspaceForRequest } from '@/lib/db/workspace';
import {
  ActorRole,
  ActorRoleSchema,
  AuditEventType,
  CLEARPATH_ENTITY,
  RETENTION_MONTHS_DEFAULT,
  RETENTION_REGIME_DEFAULT,
} from '@/lib/domain/enums';
import type { AuditPacketDTO } from '@/lib/domain/types';
import { mapRateCardRowToDTO } from '@/lib/engine/rate-card';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    const { workspaceId, applyCookie } =
      await resolveWorkspaceForRequest(request);

    const { searchParams } = new URL(request.url);
    const assetIdParam = searchParams.get('assetId')?.trim() || null;
    const isDownload = searchParams.get('download') === '1';
    const shouldLogExport =
      isDownload || searchParams.get('logExport') === '1';
    const actorName = searchParams.get('actorName')?.trim() || 'Maya Patel';
    const parsedRole = ActorRoleSchema.safeParse(searchParams.get('actorRole'));
    const actorRole = parsedRole.success
      ? parsedRole.data
      : ActorRole.COMPLIANCE_REVIEWER;

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    const [
      rateCardRows,
      assetRows,
      versionRows,
      findingRows,
      driftRows,
      partnerRows,
      reviewerRows,
      ruleRows,
    ] = await Promise.all([
      db
        .select()
        .from(rateCardEntries)
        .where(eq(rateCardEntries.workspaceId, workspaceId)),
      db.select().from(assets).where(eq(assets.workspaceId, workspaceId)),
      db
        .select()
        .from(assetVersions)
        .where(eq(assetVersions.workspaceId, workspaceId)),
      db.select().from(findings).where(eq(findings.workspaceId, workspaceId)),
      db
        .select()
        .from(driftEvents)
        .where(eq(driftEvents.workspaceId, workspaceId)),
      db
        .select()
        .from(affiliatePartners)
        .where(eq(affiliatePartners.workspaceId, workspaceId)),
      db
        .select()
        .from(reviewers)
        .where(eq(reviewers.workspaceId, workspaceId)),
      db.select().from(rules).where(eq(rules.workspaceId, workspaceId)),
    ]);

    const targetAssets = assetIdParam
      ? assetRows.filter(
          (a) => a.id === assetIdParam || a.assetCode === assetIdParam,
        )
      : assetRows;

    if (assetIdParam && targetAssets.length === 0) {
      return applyCookie(
        NextResponse.json(
          { error: `Asset "${assetIdParam}" not found in this workspace.` },
          { status: 404 },
        ),
      );
    }

    // Log export event BEFORE final chain verification so exported packet includes an unbroken chain
    if (shouldLogExport) {
      const scopedAsset = assetIdParam ? targetAssets[0] : null;
      await appendAuditEvent(db, workspaceId, {
        eventType: AuditEventType.EXAMINER_PACKET_EXPORTED,
        actorName,
        actorRole,
        entityType: scopedAsset ? 'ASSET' : 'WORKSPACE',
        entityId: scopedAsset ? scopedAsset.id : workspaceId,
        assetId: scopedAsset ? scopedAsset.id : null,
        summary: scopedAsset
          ? `Exported Regulatory Examiner Packet for ${scopedAsset.assetCode} (${CLEARPATH_ENTITY.nmlsLabel})`
          : `Exported Full Workspace Regulatory Examiner Packet (${targetAssets.length} assets · ${CLEARPATH_ENTITY.nmlsLabel})`,
        payload: {
          scope: scopedAsset ? 'SINGLE_ASSET' : 'FULL_WORKSPACE',
          assetId: scopedAsset?.id ?? null,
          assetCode: scopedAsset?.assetCode ?? null,
          assetCount: targetAssets.length,
          retentionRegime: RETENTION_REGIME_DEFAULT,
        },
        createdAt: nowIso,
      });
    }

    const [chainVerification, auditRows] = await Promise.all([
      verifyAuditChain(db, workspaceId),
      db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.workspaceId, workspaceId))
        .orderBy(asc(auditEvents.seqNo)),
    ]);

    const assetsById = new Map(assetRows.map((a) => [a.id, a]));
    const partnersById = new Map(partnerRows.map((p) => [p.id, p]));
    const reviewersById = new Map(reviewerRows.map((r) => [r.id, r]));
    const versionsById = new Map(versionRows.map((v) => [v.id, v]));
    const rulesById = new Map(ruleRows.map((r) => [r.id, r]));

    const findingsByVersionId = new Map<string, FindingRow[]>();
    for (const f of findingRows) {
      const list = findingsByVersionId.get(f.assetVersionId);
      if (list) {
        list.push(f);
      } else {
        findingsByVersionId.set(f.assetVersionId, [f]);
      }
    }

    const summaryCtx = {
      partnersById,
      reviewersById,
      versionsById,
      findingsByVersionId,
      nowMs,
    };

    const mappedRateCards = rateCardRows.map((rc) => mapRateCardRowToDTO(rc));

    const mappedAssets = targetAssets
      .sort((a, b) => a.assetCode.localeCompare(b.assetCode))
      .map((a) => {
        const assetVers = versionRows
          .filter((v) => v.assetId === a.id)
          .sort((x, y) => x.versionNumber - y.versionNumber);

        return {
          asset: buildAssetSummaryDTO(a, summaryCtx),
          versions: assetVers.map(mapAssetVersionRowToDTO),
          findings: findingRows
            .filter((f) => f.assetId === a.id)
            .map((f) => mapFindingRowToDTO(f, rulesById)),
          driftEvents: driftRows
            .filter((d) => d.assetId === a.id)
            .map((d) => mapDriftEventRowToDTO(d, assetsById, partnersById)),
        };
      });

    const targetAssetIds = new Set(targetAssets.map((a) => a.id));
    const mappedAuditEvents = auditRows
      .filter((ev) => {
        if (!assetIdParam) return true;
        return (
          (ev.assetId !== null && targetAssetIds.has(ev.assetId)) ||
          ev.entityType === 'RATE_CARD' ||
          ev.eventType === AuditEventType.EXAMINER_PACKET_EXPORTED
        );
      })
      .map(mapAuditEventRowToDTO);

    const packet: AuditPacketDTO = {
      packetVersion: '1.0',
      generatedAt: nowIso,
      workspaceId,
      entity: {
        legalName: CLEARPATH_ENTITY.legalName,
        nmlsId: CLEARPATH_ENTITY.nmlsId,
        retentionRegime: RETENTION_REGIME_DEFAULT,
        retentionCitation: CLEARPATH_ENTITY.retentionCitation,
        retentionMonths: RETENTION_MONTHS_DEFAULT,
      },
      chainVerification,
      rateCards: mappedRateCards,
      assets: mappedAssets,
      auditEvents: mappedAuditEvents,
    };

    const headers: Record<string, string> = {
      'Cache-Control': 'no-store',
    };
    if (isDownload) {
      const stamp = nowIso.slice(0, 10);
      const safeSuffix = assetIdParam
        ? `-${assetIdParam.replace(/[^a-zA-Z0-9_-]/g, '')}`
        : '';
      headers['Content-Disposition'] =
        `attachment; filename="clearpath-examiner-packet${safeSuffix}-${stamp}.json"`;
    }

    return applyCookie(NextResponse.json(packet, { headers }));
  } catch (err) {
    console.error('[GET /api/audit/export] error:', err);
    return NextResponse.json(
      { error: 'Failed to generate Regulatory Examiner Audit Packet.' },
      { status: 500 },
    );
  }
}
