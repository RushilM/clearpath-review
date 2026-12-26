import { NextResponse } from 'next/server';
import { db } from '@/lib/db/client';
import { resolveWorkspaceForRequest } from '@/lib/db/workspace';
import { jsonError, loadWorkspaceReviewers } from '@/app/api/assets/_helpers';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    const { workspaceId, applyCookie } = await resolveWorkspaceForRequest(request);
    const reviewers = await loadWorkspaceReviewers(db, workspaceId);

    return applyCookie(NextResponse.json({ reviewers }, { status: 200 }));
  } catch (err) {
    console.error('[GET /api/reviewers] unexpected error:', err);
    return jsonError(
      500,
      'Failed to load reviewer team capacity.',
      err instanceof Error ? err.message : undefined,
    );
  }
}
