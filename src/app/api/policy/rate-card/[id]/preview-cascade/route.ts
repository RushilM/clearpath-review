import { NextResponse } from 'next/server';
import { db } from '@/lib/db/client';
import { resolveWorkspaceForRequest } from '@/lib/db/workspace';
import { previewRateCardCascade } from '@/lib/engine/rate-card';
import { RateCardPatchSchema } from '../../../_shared';

export const runtime = 'nodejs';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { workspaceId, applyCookie } =
      await resolveWorkspaceForRequest(request);
    const { id } = await context.params;

    const rawBody = await request.json().catch(() => null);
    const parsed = RateCardPatchSchema.safeParse(rawBody);
    if (!parsed.success) {
      return applyCookie(
        NextResponse.json(
          {
            error: 'Invalid rate-card patch payload.',
            details: parsed.error.flatten(),
          },
          { status: 400 },
        ),
      );
    }

    try {
      const preview = await previewRateCardCascade(
        db,
        workspaceId,
        id,
        parsed.data,
      );
      return applyCookie(NextResponse.json(preview));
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
    console.error('[POST /api/policy/rate-card/[id]/preview-cascade] error:', err);
    return NextResponse.json(
      { error: 'Failed to preview rate-card blast radius.' },
      { status: 500 },
    );
  }
}
