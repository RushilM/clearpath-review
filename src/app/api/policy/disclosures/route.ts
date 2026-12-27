import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { mapDisclosureRowToDTO } from '@/app/api/assets/_helpers';
import { db } from '@/lib/db/client';
import {
  assets,
  assetVersions,
  disclosureSnippets,
  rateCardEntries,
} from '@/lib/db/schema';
import { resolveWorkspaceForRequest } from '@/lib/db/workspace';
import type { AssetMetadata, DisclosureSnippetDTO } from '@/lib/domain/types';
import {
  interpolateDisclosuresWithRateCards,
  type InterpolatedDisclosure,
} from '@/lib/policy/interpolate-disclosure';
import { safeJsonParse } from '@/lib/utils';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    const { workspaceId, applyCookie } =
      await resolveWorkspaceForRequest(request);

    const [snippetRows, assetRows, versionRows, rateCardRows] =
      await Promise.all([
        db
          .select()
          .from(disclosureSnippets)
          .where(eq(disclosureSnippets.workspaceId, workspaceId)),
        db.select().from(assets).where(eq(assets.workspaceId, workspaceId)),
        db
          .select()
          .from(assetVersions)
          .where(eq(assetVersions.workspaceId, workspaceId)),
        db
          .select()
          .from(rateCardEntries)
          .where(eq(rateCardEntries.workspaceId, workspaceId)),
      ]);

    const versionById = new Map(versionRows.map((v) => [v.id, v]));

    const assetContexts = assetRows.map((a) => {
      const metadata = safeJsonParse<AssetMetadata>(a.metadataJson, {});
      const currentVer = a.currentVersionId
        ? versionById.get(a.currentVersionId)
        : undefined;
      return {
        product: a.product,
        channel: a.channel,
        disclosureIdsUsed: new Set(metadata.disclosureIdsUsed ?? []),
        lowerCanonicalText: (currentVer?.canonicalText ?? '').toLowerCase(),
      };
    });

    const interpolatedDisclosures = interpolateDisclosuresWithRateCards(
      snippetRows.map((row) => mapDisclosureRowToDTO(row)),
      rateCardRows,
    );

    const disclosures: Array<InterpolatedDisclosure<DisclosureSnippetDTO>> =
      interpolatedDisclosures
        .map((snippet) => {
          let usageCount = 0;
          for (const ctx of assetContexts) {
            if (ctx.disclosureIdsUsed.has(snippet.id)) {
              usageCount += 1;
              continue;
            }

            const productMatches =
              snippet.product === 'ALL' || snippet.product === ctx.product;
            const channelMatches =
              snippet.channel === 'ALL' || snippet.channel === ctx.channel;

            if (
              productMatches &&
              channelMatches &&
              snippet.requiredTokens.length > 0 &&
              ctx.lowerCanonicalText.length > 0 &&
              snippet.requiredTokens.every((tok) =>
                ctx.lowerCanonicalText.includes(tok.toLowerCase()),
              )
            ) {
              usageCount += 1;
            }
          }

          return {
            ...snippet,
            usageCount,
          };
        })
        .sort((a, b) => a.id.localeCompare(b.id));

    return applyCookie(
      NextResponse.json(
        { disclosures },
        { headers: { 'Cache-Control': 'no-store' } },
      ),
    );
  } catch (err) {
    console.error('[GET /api/policy/disclosures] error:', err);
    return NextResponse.json(
      { error: 'Failed to load approved disclosures.' },
      { status: 500 },
    );
  }
}
