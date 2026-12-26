import { NextResponse } from 'next/server';
import { CLEARPATH_LEGACY_CSV } from '@/lib/db/seed-data';
import { resolveWorkspaceForRequest } from '@/lib/db/workspace';
import { jsonError } from '@/app/api/assets/_helpers';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    const { applyCookie } = await resolveWorkspaceForRequest(request);

    const response = new NextResponse(CLEARPATH_LEGACY_CSV, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition':
          'attachment; filename="clearpath_legacy_tracker.csv"',
        'Cache-Control': 'no-store',
      },
    });

    return applyCookie(response);
  } catch (err) {
    console.error('[GET /api/assets/sample-csv] unexpected error:', err);
    return jsonError(
      500,
      'Failed to serve sample legacy CSV tracker.',
      err instanceof Error ? err.message : undefined,
    );
  }
}
