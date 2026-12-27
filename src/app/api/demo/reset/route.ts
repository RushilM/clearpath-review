import { NextResponse } from 'next/server';
import { ActorRole, AuditEventType } from '@/lib/domain/enums';
import { appendAuditEvent } from '@/lib/db/audit';
import { db } from '@/lib/db/client';
import { resetWorkspace } from '@/lib/db/seed';
import {
  resolveWorkspaceForRequest,
  setWorkspaceCookie,
} from '@/lib/db/workspace';
import { jsonError } from '@/app/api/assets/_helpers';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  try {
    // Resolve workspace without seeding first; resetWorkspace atomically clears + re-seeds
    // Strictly preserves the user's `cp_llm_session` OAuth cookie untouched.
    const { workspaceId, isNew } = await resolveWorkspaceForRequest(request, {
      skipSeed: true,
    });

    await resetWorkspace(db, workspaceId);

    await appendAuditEvent(db, workspaceId, {
      eventType: AuditEventType.DEMO_WORKSPACE_RESET,
      actorName: 'Demo Workspace Reset',
      actorRole: ActorRole.SYSTEM,
      entityType: 'workspace',
      entityId: workspaceId,
      assetId: null,
      summary:
        'Atomically reset demo workspace to canonical 14-asset ClearPath Financial dataset with refreshed relative SLA clocks.',
      payload: {
        workspaceId,
        preservedOAuthSession: true,
      },
    });

    const response = NextResponse.json(
      { ok: true, workspaceId },
      { status: 200 },
    );
    if (isNew) {
      setWorkspaceCookie(response, workspaceId, request);
    }
    return response;
  } catch (err) {
    console.error('[POST /api/demo/reset] unexpected error:', err);
    return jsonError(
      500,
      'Failed to reset demo workspace.',
      err instanceof Error ? err.message : undefined,
    );
  }
}
