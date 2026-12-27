import { and, eq, inArray } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import {
  mapDisclosureRowToDTO,
  mapDriftEventRowToDTO,
  mapFindingRowToDTO,
} from '@/app/api/assets/_helpers';
import { db } from '@/lib/db/client';
import {
  affiliatePartners,
  assets,
  assetVersions,
  disclosureSnippets,
  driftEvents,
  findings,
  rateCardEntries,
  rules,
} from '@/lib/db/schema';
import { resolveWorkspaceForRequest } from '@/lib/db/workspace';
import {
  AssetStatus,
  Channel,
  DriftStatus,
  FindingStatus,
  PartnerCompModel,
  PartnerRiskRating,
  Product,
} from '@/lib/domain/enums';
import type {
  AssetMetadata,
  PartnerPortalDTO,
  PartnerPortalPlacementDTO,
  SecurityTelemetry,
} from '@/lib/domain/types';
import { mapRateCardRowToDTO } from '@/lib/engine/rate-card';
import { interpolateDisclosuresWithRateCards } from '@/lib/policy/interpolate-disclosure';
import { safeJsonParse } from '@/lib/utils';

export const runtime = 'nodejs';

export async function GET(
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

    // STRICTLY scoped to ONLY this partner's placements — zero other ClearPath internal assets
    const partnerAssets = await db
      .select()
      .from(assets)
      .where(
        and(
          eq(assets.workspaceId, workspaceId),
          eq(assets.affiliatePartnerId, partner.id),
        ),
      );

    const partnerAssetIds = partnerAssets.map((a) => a.id);
    const partnerProducts = Array.from(
      new Set(partnerAssets.map((a) => a.product)),
    );

    const [
      versionRows,
      findingRows,
      driftRows,
      rateCardRows,
      disclosureRows,
      ruleRows,
    ] = await Promise.all([
      partnerAssetIds.length > 0
        ? db
            .select()
            .from(assetVersions)
            .where(
              and(
                eq(assetVersions.workspaceId, workspaceId),
                inArray(assetVersions.assetId, partnerAssetIds),
              ),
            )
        : Promise.resolve([]),
      partnerAssetIds.length > 0
        ? db
            .select()
            .from(findings)
            .where(
              and(
                eq(findings.workspaceId, workspaceId),
                inArray(findings.assetId, partnerAssetIds),
              ),
            )
        : Promise.resolve([]),
      partnerAssetIds.length > 0
        ? db
            .select()
            .from(driftEvents)
            .where(
              and(
                eq(driftEvents.workspaceId, workspaceId),
                inArray(driftEvents.assetId, partnerAssetIds),
              ),
            )
        : Promise.resolve([]),
      db
        .select()
        .from(rateCardEntries)
        .where(eq(rateCardEntries.workspaceId, workspaceId)),
      db
        .select()
        .from(disclosureSnippets)
        .where(eq(disclosureSnippets.workspaceId, workspaceId)),
      db.select().from(rules).where(eq(rules.workspaceId, workspaceId)),
    ]);

    const rulesById = new Map(ruleRows.map((r) => [r.id, r]));
    const assetsById = new Map(partnerAssets.map((a) => [a.id, a]));
    const partnerMap = new Map([[partner.id, partner]]);
    const allDisclosures = interpolateDisclosuresWithRateCards(
      disclosureRows.map((d) => mapDisclosureRowToDTO(d)),
      rateCardRows,
    );

    type EnrichedPartnerPlacement = PartnerPortalPlacementDTO & {
      canonicalText: string;
      rawContent: string;
      hadHiddenMarkup: boolean;
    };

    const placements: EnrichedPartnerPlacement[] = partnerAssets.map(
      (asset) => {
        const assetVers = versionRows
          .filter((v) => v.assetId === asset.id)
          .sort((a, b) => b.versionNumber - a.versionNumber);
        const currentVer =
          assetVers.find((v) => v.id === asset.currentVersionId) ??
          assetVers[0] ??
          null;

        const openFindings = findingRows
          .filter(
            (f) =>
              f.assetId === asset.id &&
              (!currentVer || f.assetVersionId === currentVer.id) &&
              f.status === FindingStatus.OPEN,
          )
          .map((f) => mapFindingRowToDTO(f, rulesById));

        const openDrifts = driftRows
          .filter(
            (d) =>
              d.assetId === asset.id &&
              (d.status === DriftStatus.OPEN ||
                d.status === DriftStatus.REMEDIATION_SENT),
          )
          .map((d) => mapDriftEventRowToDTO(d, assetsById, partnerMap));

        const requiredDisclosures = allDisclosures.filter(
          (d) =>
            d.id === 'DISC-AFF-FTC' ||
            d.channel === Channel.AFFILIATE_PAGE ||
            d.product === asset.product,
        );

        const metadata = safeJsonParse<AssetMetadata>(asset.metadataJson, {});
        const monitoredUrl =
          metadata.channelFields?.monitoredUrl ?? partner.monitoredUrl ?? null;

        const rawContent = currentVer?.rawContent ?? '';
        const canonicalText = currentVer?.canonicalText ?? rawContent;
        const telemetry = safeJsonParse<SecurityTelemetry | null>(
          currentVer?.securityTelemetryJson,
          null,
        );
        const hadHiddenMarkup = Boolean(
          telemetry?.hasCloaking ||
            telemetry?.hasAdversarialOverride ||
            (telemetry?.hiddenArtifactCount ?? 0) > 0 ||
            (/<!--|<style\b|display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0/i.test(
              rawContent,
            ) &&
              rawContent.trim() !== canonicalText.trim()),
        );

        return {
          assetId: asset.id,
          assetCode: asset.assetCode,
          title: asset.title,
          product: asset.product as Product,
          status: asset.status as AssetStatus,
          monitoredUrl,
          currentVersionNumber: currentVer?.versionNumber ?? 1,
          // Default editor copy to sanitized consumer-visible text (never raw HTML/comments)
          currentCopy: canonicalText,
          canonicalText,
          rawContent,
          hadHiddenMarkup,
          openFindings,
          openDrifts,
          requiredDisclosures,
          lastScannedAt: partner.lastScannedAt ?? null,
        };
      },
    );

    const relevantRateCards = (
      partnerProducts.length > 0
        ? rateCardRows.filter((rc) => partnerProducts.includes(rc.product))
        : rateCardRows
    ).map((rc) => mapRateCardRowToDTO(rc));

    const payload: PartnerPortalDTO = {
      partner: {
        id: partner.id,
        name: partner.name,
        domain: partner.domain,
        compModel: partner.compModel as PartnerCompModel,
        complianceScore: partner.complianceScore,
        riskRating: partner.riskRating as PartnerRiskRating,
      },
      portalToken: partner.portalToken,
      placements,
      activeRateCards: relevantRateCards,
    };

    return applyCookie(
      NextResponse.json(payload, { headers: { 'Cache-Control': 'no-store' } }),
    );
  } catch (err) {
    console.error('[GET /api/partner/[token]] error:', err);
    return NextResponse.json(
      { error: 'Failed to load scoped partner compliance portal.' },
      { status: 500 },
    );
  }
}
