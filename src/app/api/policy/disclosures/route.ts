import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { mapDisclosureRowToDTO } from '@/app/api/assets/_helpers';
import { db } from '@/lib/db/client';
import { assets, assetVersions, disclosureSnippets } from '@/lib/db/schema';
import { resolveWorkspaceForRequest } from '@/lib/db/workspace';
import type { AssetMetadata, DisclosureSnippetDTO } from '@/lib/domain/types';
import { safeJsonParse } from '@/lib/utils';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    const { workspaceId, applyCookie } =
      await resolveWorkspaceForRequest(request);

    const [snippetRows, assetRows, versionRows] = await Promise.all([
      db
        .select()
        .from(disclosureSnippets)
        .where(eq(disclosureSnippets.workspaceId, workspaceId)),
      db.select().from(assets).where(eq(assets.workspaceId, workspaceId)),
      db
        .select()
        .from(assetVersions)
        .where(eq(assetVersions.workspaceId, workspaceId)),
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

    const disclosures: DisclosureSnippetDTO[] = snippetRows
      .map((row) => {
        const requiredTokens = safeJsonParse<string[]>(
          row.requiredTokensJson,
          [],
        );

        let usageCount = 0;
        for (const ctx of assetContexts) {
          if (ctx.disclosureIdsUsed.has(row.id)) {
            usageCount += 1;
            continue;
          }

          const productMatches =
            row.product === 'ALL' || row.product === ctx.product;
          const channelMatches =
            row.channel === 'ALL' || row.channel === ctx.channel;

          if (
            productMatches &&
            channelMatches &&
            requiredTokens.length > 0 &&
            ctx.lowerCanonicalText.length > 0 &&
            requiredTokens.every((tok) =>
              ctx.lowerCanonicalText.includes(tok.toLowerCase()),
            )
          ) {
            usageCount += 1;
          }
        }

        return mapDisclosureRowToDTO(row, usageCount);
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
