import { NextResponse } from 'next/server';
import { db } from '@/lib/db/client';
import { resolveWorkspaceForRequest } from '@/lib/db/workspace';
import { computeLiveAnalytics } from '@/lib/engine/scoring';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    const { workspaceId, applyCookie } =
      await resolveWorkspaceForRequest(request);

    const analytics = await computeLiveAnalytics(db, workspaceId);

    return applyCookie(
      NextResponse.json(analytics, {
        headers: { 'Cache-Control': 'no-store' },
      }),
    );
  } catch (err) {
    console.error('[GET /api/analytics] error:', err);
    return NextResponse.json(
      { error: 'Failed to compute live throughput analytics.' },
      { status: 500 },
    );
  }
}
