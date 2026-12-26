import { desc, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { mapAuditEventRowToDTO, verifyAuditChain } from '@/lib/db/audit';
import { db } from '@/lib/db/client';
import { auditEvents } from '@/lib/db/schema';
import { resolveWorkspaceForRequest } from '@/lib/db/workspace';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    const { workspaceId, applyCookie } =
      await resolveWorkspaceForRequest(request);

    const { searchParams } = new URL(request.url);
    const eventTypeFilter = searchParams.get('eventType')?.trim() || '';
    const assetIdFilter = searchParams.get('assetId')?.trim() || '';
    const actorRoleFilter = searchParams.get('actorRole')?.trim() || '';
    const searchFilter = searchParams.get('search')?.trim().toLowerCase() || '';

    const [verification, rows] = await Promise.all([
      verifyAuditChain(db, workspaceId),
      db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.workspaceId, workspaceId))
        .orderBy(desc(auditEvents.seqNo)),
    ]);

    let events = rows.map(mapAuditEventRowToDTO);

    if (eventTypeFilter && eventTypeFilter !== 'ALL') {
      events = events.filter((ev) => ev.eventType === eventTypeFilter);
    }
    if (assetIdFilter) {
      events = events.filter(
        (ev) => ev.assetId === assetIdFilter || ev.entityId === assetIdFilter,
      );
    }
    if (actorRoleFilter && actorRoleFilter !== 'ALL') {
      events = events.filter((ev) => ev.actorRole === actorRoleFilter);
    }
    if (searchFilter) {
      events = events.filter(
        (ev) =>
          ev.summary.toLowerCase().includes(searchFilter) ||
          ev.actorName.toLowerCase().includes(searchFilter) ||
          ev.entityId.toLowerCase().includes(searchFilter) ||
          (ev.assetId ?? '').toLowerCase().includes(searchFilter) ||
          ev.eventHash.toLowerCase().includes(searchFilter) ||
          ev.prevHash.toLowerCase().includes(searchFilter),
      );
    }

    return applyCookie(
      NextResponse.json(
        {
          events,
          verification,
        },
        { headers: { 'Cache-Control': 'no-store' } },
      ),
    );
  } catch (err) {
    console.error('[GET /api/audit] error:', err);
    return NextResponse.json(
      { error: 'Failed to load immutable audit ledger.' },
      { status: 500 },
    );
  }
}
