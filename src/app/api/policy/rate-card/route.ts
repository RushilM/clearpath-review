import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { db } from '@/lib/db/client';
import { assets, rateCardEntries } from '@/lib/db/schema';
import { resolveWorkspaceForRequest } from '@/lib/db/workspace';
import { AssetStatus } from '@/lib/domain/enums';
import { mapRateCardRowToDTO } from '@/lib/engine/rate-card';

export const runtime = 'nodejs';

const LIVE_STATUSES = new Set<string>([
  AssetStatus.APPROVED,
  AssetStatus.EXPIRING_SOON,
  AssetStatus.STALE_RATE_DRIFT,
]);

const PRODUCT_ORDER: Record<string, number> = {
  PERSONAL_LOAN: 1,
  CREDIT_CARD: 2,
  MORTGAGE_PREQUAL: 3,
};

export async function GET(request: Request) {
  try {
    const { workspaceId, applyCookie } =
      await resolveWorkspaceForRequest(request);

    const [rcRows, assetRows] = await Promise.all([
      db
        .select()
        .from(rateCardEntries)
        .where(eq(rateCardEntries.workspaceId, workspaceId)),
      db.select().from(assets).where(eq(assets.workspaceId, workspaceId)),
    ]);

    const liveCountByProduct = new Map<string, number>();
    for (const asset of assetRows) {
      if (!LIVE_STATUSES.has(asset.status)) continue;
      liveCountByProduct.set(
        asset.product,
        (liveCountByProduct.get(asset.product) ?? 0) + 1,
      );
    }

    const rateCards = rcRows
      .map((row) =>
        mapRateCardRowToDTO(row, liveCountByProduct.get(row.product) ?? 0),
      )
      .sort(
        (a, b) =>
          (PRODUCT_ORDER[a.product] ?? 99) - (PRODUCT_ORDER[b.product] ?? 99) ||
          a.id.localeCompare(b.id),
      );

    return applyCookie(
      NextResponse.json(
        { rateCards },
        { headers: { 'Cache-Control': 'no-store' } },
      ),
    );
  } catch (err) {
    console.error('[GET /api/policy/rate-card] error:', err);
    return NextResponse.json(
      { error: 'Failed to load live rate cards.' },
      { status: 500 },
    );
  }
}
