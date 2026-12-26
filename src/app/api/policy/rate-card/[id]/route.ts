import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db/client';
import { resolveWorkspaceForRequest } from '@/lib/db/workspace';
import { ActorRole, ActorRoleSchema } from '@/lib/domain/enums';
import { executeRateCardCascade } from '@/lib/engine/rate-card';
import { RateCardPatchSchema, WRITE_ROLES } from '../../_shared';

export const runtime = 'nodejs';

const UpdateRateCardSchema = RateCardPatchSchema.extend({
  actorName: z.string().trim().min(1).optional(),
  actorRole: ActorRoleSchema.optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { workspaceId, applyCookie } =
      await resolveWorkspaceForRequest(request);
    const { id } = await context.params;

    const rawBody = await request.json().catch(() => null);
    const parsed = UpdateRateCardSchema.safeParse(rawBody);
    if (!parsed.success) {
      return applyCookie(
        NextResponse.json(
          {
            error: 'Invalid rate-card update payload.',
            details: parsed.error.flatten(),
          },
          { status: 400 },
        ),
      );
    }

    const { actorName: rawActorName, actorRole: rawActorRole, ...patch } =
      parsed.data;
    const actorName = rawActorName ?? 'Maya Patel';
    const actorRole = rawActorRole ?? ActorRole.COMPLIANCE_REVIEWER;

    if (!WRITE_ROLES.has(actorRole)) {
      return applyCookie(
        NextResponse.json(
          {
            error:
              'Forbidden: only Compliance Reviewer or Legal Approver personas may publish live rate-card changes.',
          },
          { status: 403 },
        ),
      );
    }

    try {
      const result = await executeRateCardCascade(db, workspaceId, id, patch, {
        name: actorName,
        role: actorRole,
      });
      return applyCookie(NextResponse.json(result));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('not found')) {
        return applyCookie(
          NextResponse.json({ error: msg }, { status: 404 }),
        );
      }
      throw err;
    }
  } catch (err) {
    console.error('[PATCH /api/policy/rate-card/[id]] error:', err);
    return NextResponse.json(
      { error: 'Failed to execute live rate-card cascade.' },
      { status: 500 },
    );
  }
}
