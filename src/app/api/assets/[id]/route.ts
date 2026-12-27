import { and, asc, desc, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { SEVERITY_RANK, type Severity } from '@/lib/domain/enums';
import type { AssetDetailDTO, DeltaDiffResult } from '@/lib/domain/types';
import { mapAuditEventRowToDTO } from '@/lib/db/audit';
import { db } from '@/lib/db/client';
import {
  affiliatePartners,
  assetVersions,
  assets,
  auditEvents,
  comments,
  disclosureSnippets,
  driftEvents,
  findings,
  rateCardEntries,
  rules,
} from '@/lib/db/schema';
import { resolveWorkspaceForRequest } from '@/lib/db/workspace';
import { computeDeltaDiff } from '@/lib/engine/diff';
import { findMatchingPrecedents } from '@/lib/engine/precedents';
import { mapRateCardRowToDTO } from '@/lib/engine/rate-card';
import { interpolateDisclosuresWithRateCards } from '@/lib/policy/interpolate-disclosure';
import {
  findAssetByIdOrCode,
  jsonError,
  loadWorkspaceAssetSummaries,
  mapAffiliatePartnerRowToDTO,
  mapAssetVersionRowToDTO,
  mapCommentRowToDTO,
  mapDisclosureRowToDTO,
  mapDriftEventRowToDTO,
  mapFindingRowToDTO,
} from '@/app/api/assets/_helpers';

export const runtime = 'nodejs';

export async function GET(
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

    const [
      versionRows,
      findingRows,
      commentRows,
      rateCardRows,
      partnerRows,
      driftRows,
      auditRows,
      ruleRows,
      disclosureRows,
      precedents,
      allSummaries,
    ] = await Promise.all([
      db
        .select()
        .from(assetVersions)
        .where(
          and(
            eq(assetVersions.workspaceId, workspaceId),
            eq(assetVersions.assetId, assetRow.id),
          ),
        )
        .orderBy(asc(assetVersions.versionNumber)),
      db
        .select()
        .from(findings)
        .where(
          and(
            eq(findings.workspaceId, workspaceId),
            eq(findings.assetId, assetRow.id),
          ),
        ),
      db
        .select()
        .from(comments)
        .where(
          and(
            eq(comments.workspaceId, workspaceId),
            eq(comments.assetId, assetRow.id),
          ),
        )
        .orderBy(asc(comments.createdAt)),
      db
        .select()
        .from(rateCardEntries)
        .where(eq(rateCardEntries.workspaceId, workspaceId)),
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
      db
        .select()
        .from(driftEvents)
        .where(
          and(
            eq(driftEvents.workspaceId, workspaceId),
            eq(driftEvents.assetId, assetRow.id),
          ),
        )
        .orderBy(desc(driftEvents.detectedAt)),
      db
        .select()
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.workspaceId, workspaceId),
            eq(auditEvents.assetId, assetRow.id),
          ),
        )
        .orderBy(desc(auditEvents.seqNo)),
      db.select().from(rules).where(eq(rules.workspaceId, workspaceId)),
      db
        .select()
        .from(disclosureSnippets)
        .where(eq(disclosureSnippets.workspaceId, workspaceId))
        .orderBy(asc(disclosureSnippets.id)),
      findMatchingPrecedents(db, workspaceId, assetRow.id, { limit: 3 }),
      loadWorkspaceAssetSummaries(db, workspaceId),
    ]);

    const assetSummary = allSummaries.find((s) => s.id === assetRow.id);
    if (!assetSummary) {
      return applyCookie(
        jsonError(404, `Asset "${decodedId}" summary could not be assembled.`),
      );
    }

    const queueIds = allSummaries.map((s) => s.id);
    const versions = versionRows.map(mapAssetVersionRowToDTO);
    const currentVersion =
      versions.find((v) => v.id === assetRow.currentVersionId) ??
      versions[versions.length - 1] ??
      null;

    const ruleMap = new Map(ruleRows.map((r) => [r.id, r]));
    const mappedFindings = findingRows
      .map((f) => mapFindingRowToDTO(f, ruleMap))
      .sort((a, b) => {
        const sevDiff =
          (SEVERITY_RANK[b.severity as Severity] ?? 0) -
          (SEVERITY_RANK[a.severity as Severity] ?? 0);
        if (sevDiff !== 0) return sevDiff;
        return a.ruleId.localeCompare(b.ruleId);
      });

    const assetMap = new Map([[assetRow.id, assetRow]]);
    const partnerRow = partnerRows[0] ?? null;
    const partnerMap = partnerRow
      ? new Map([[partnerRow.id, partnerRow]])
      : new Map();

    let partnerPlacementsCount: number | undefined;
    if (partnerRow) {
      const linked = await db
        .select({ id: assets.id })
        .from(assets)
        .where(
          and(
            eq(assets.workspaceId, workspaceId),
            eq(assets.affiliatePartnerId, partnerRow.id),
          ),
        );
      partnerPlacementsCount = linked.length;
    }

    // Compute or reuse Delta Diff between the latest two versions
    let deltaDiff: DeltaDiffResult | null = null;
    if (versions.length >= 2) {
      const latest = versions[versions.length - 1];
      const previous = versions[versions.length - 2];
      deltaDiff =
        latest.deltaSummary ??
        computeDeltaDiff(previous.canonicalText, latest.canonicalText, {
          fromVersionNumber: previous.versionNumber,
          toVersionNumber: latest.versionNumber,
        });
    }

    const matchingRateCardRow =
      rateCardRows.find((rc) => rc.product === assetRow.product) ?? null;

    const interpolatedDisclosures = interpolateDisclosuresWithRateCards(
      disclosureRows.map((d) => mapDisclosureRowToDTO(d)),
      rateCardRows,
    );

    const detail: AssetDetailDTO & { queueIds: string[] } = {
      asset: assetSummary,
      versions,
      currentVersion,
      findings: mappedFindings,
      comments: commentRows.map(mapCommentRowToDTO),
      rateCard: matchingRateCardRow ? mapRateCardRowToDTO(matchingRateCardRow) : null,
      affiliatePartner: partnerRow
        ? mapAffiliatePartnerRowToDTO(partnerRow, partnerPlacementsCount)
        : null,
      driftEvents: driftRows.map((d) =>
        mapDriftEventRowToDTO(d, assetMap, partnerMap),
      ),
      precedents,
      deltaDiff,
      auditEvents: auditRows.map(mapAuditEventRowToDTO),
      disclosures: interpolatedDisclosures,
      queueIds,
    };

    return applyCookie(NextResponse.json(detail, { status: 200 }));
  } catch (err) {
    console.error('[GET /api/assets/[id]] unexpected error:', err);
    return jsonError(
      500,
      'Failed to load asset workbench detail.',
      err instanceof Error ? err.message : undefined,
    );
  }
}
