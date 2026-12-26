import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import {
  buildAssetSummaryDTO,
  mapAffiliatePartnerRowToDTO,
  mapDriftEventRowToDTO,
} from '@/app/api/assets/_helpers';
import { db } from '@/lib/db/client';
import {
  affiliatePartners,
  assets,
  assetVersions,
  driftEvents,
  findings,
  reviewers,
  type FindingRow,
} from '@/lib/db/schema';
import { resolveWorkspaceForRequest } from '@/lib/db/workspace';
import { AssetStatus, DriftStatus } from '@/lib/domain/enums';
import type {
  AffiliatePartnerDTO,
  AssetSummaryDTO,
  DriftEventDTO,
} from '@/lib/domain/types';

export const runtime = 'nodejs';

const FOURTEEN_DAYS_MS = 14 * 24 * 60 * 60 * 1000;

export async function GET(request: Request) {
  try {
    const { workspaceId, applyCookie } =
      await resolveWorkspaceForRequest(request);
    const nowMs = Date.now();

    const [
      partnerRows,
      driftRows,
      assetRows,
      versionRows,
      findingRows,
      reviewerRows,
    ] = await Promise.all([
      db
        .select()
        .from(affiliatePartners)
        .where(eq(affiliatePartners.workspaceId, workspaceId)),
      db
        .select()
        .from(driftEvents)
        .where(eq(driftEvents.workspaceId, workspaceId)),
      db.select().from(assets).where(eq(assets.workspaceId, workspaceId)),
      db
        .select()
        .from(assetVersions)
        .where(eq(assetVersions.workspaceId, workspaceId)),
      db.select().from(findings).where(eq(findings.workspaceId, workspaceId)),
      db
        .select()
        .from(reviewers)
        .where(eq(reviewers.workspaceId, workspaceId)),
    ]);

    const assetsById = new Map(assetRows.map((a) => [a.id, a]));
    const partnersById = new Map(partnerRows.map((p) => [p.id, p]));
    const reviewersById = new Map(reviewerRows.map((r) => [r.id, r]));
    const versionsById = new Map(versionRows.map((v) => [v.id, v]));

    const findingsByVersionId = new Map<string, FindingRow[]>();
    for (const f of findingRows) {
      const list = findingsByVersionId.get(f.assetVersionId);
      if (list) {
        list.push(f);
      } else {
        findingsByVersionId.set(f.assetVersionId, [f]);
      }
    }

    const placementsCountByPartner = new Map<string, number>();
    for (const a of assetRows) {
      if (!a.affiliatePartnerId) continue;
      placementsCountByPartner.set(
        a.affiliatePartnerId,
        (placementsCountByPartner.get(a.affiliatePartnerId) ?? 0) + 1,
      );
    }

    const openDriftCountByPartner = new Map<string, number>();
    for (const d of driftRows) {
      if (!d.affiliatePartnerId) continue;
      if (
        d.status === DriftStatus.OPEN ||
        d.status === DriftStatus.REMEDIATION_SENT
      ) {
        openDriftCountByPartner.set(
          d.affiliatePartnerId,
          (openDriftCountByPartner.get(d.affiliatePartnerId) ?? 0) + 1,
        );
      }
    }

    const partners: AffiliatePartnerDTO[] = partnerRows
      .map((row) => ({
        ...mapAffiliatePartnerRowToDTO(
          row,
          placementsCountByPartner.get(row.id) ?? 0,
        ),
        activeDriftCount:
          openDriftCountByPartner.get(row.id) ?? row.activeDriftCount,
      }))
      .sort(
        (a, b) =>
          a.complianceScore - b.complianceScore ||
          b.activeDriftCount - a.activeDriftCount ||
          a.name.localeCompare(b.name),
      );

    const mappedDrifts: DriftEventDTO[] = driftRows
      .map((row) => mapDriftEventRowToDTO(row, assetsById, partnersById))
      .sort(
        (a, b) =>
          new Date(b.detectedAt).getTime() - new Date(a.detectedAt).getTime(),
      );

    const summaryCtx = {
      partnersById,
      reviewersById,
      versionsById,
      findingsByVersionId,
      nowMs,
    };

    const expiringAssets: AssetSummaryDTO[] = assetRows
      .filter((a) => {
        if (
          a.status === AssetStatus.EXPIRING_SOON ||
          a.status === AssetStatus.EXPIRED
        ) {
          return true;
        }
        if (a.status === AssetStatus.APPROVED && a.expiresAt) {
          const expMs = new Date(a.expiresAt).getTime();
          if (!Number.isNaN(expMs) && expMs - nowMs <= FOURTEEN_DAYS_MS) {
            return true;
          }
        }
        return false;
      })
      .map((a) => buildAssetSummaryDTO(a, summaryCtx))
      .sort((a, b) => {
        const ea = a.expiresAt ? new Date(a.expiresAt).getTime() : Infinity;
        const eb = b.expiresAt ? new Date(b.expiresAt).getTime() : Infinity;
        return ea - eb;
      });

    return applyCookie(
      NextResponse.json(
        {
          partners,
          driftEvents: mappedDrifts,
          expiringAssets,
        },
        { headers: { 'Cache-Control': 'no-store' } },
      ),
    );
  } catch (err) {
    console.error('[GET /api/affiliates] error:', err);
    return NextResponse.json(
      { error: 'Failed to load affiliate monitoring data.' },
      { status: 500 },
    );
  }
}
