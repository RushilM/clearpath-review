import { and, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { mapDriftEventRowToDTO } from '@/app/api/assets/_helpers';
import { appendAuditEvent } from '@/lib/db/audit';
import { db } from '@/lib/db/client';
import { affiliatePartners, assets, driftEvents } from '@/lib/db/schema';
import { resolveWorkspaceForRequest } from '@/lib/db/workspace';
import {
  ActorRole,
  ActorRoleSchema,
  AuditEventType,
  CLEARPATH_ENTITY,
  DRIFT_TYPE_LABELS,
  DriftStatus,
  DriftType,
} from '@/lib/domain/enums';

export const runtime = 'nodejs';

const RemediateRequestSchema = z.object({
  actorName: z.string().trim().min(1).optional(),
  actorRole: ActorRoleSchema.optional(),
  noticeBody: z.string().trim().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { workspaceId, applyCookie } =
      await resolveWorkspaceForRequest(request);
    const { id } = await context.params;

    const rawBody = await request.json().catch(() => ({}));
    const parsed = RemediateRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return applyCookie(
        NextResponse.json(
          {
            error: 'Invalid remediation request body.',
            details: parsed.error.flatten(),
          },
          { status: 400 },
        ),
      );
    }

    const actorName = parsed.data.actorName ?? 'Samira Chen';
    const actorRole = parsed.data.actorRole ?? ActorRole.AFFILIATE_OPS;
    const nowIso = new Date().toISOString();

    const [existing] = await db
      .select()
      .from(driftEvents)
      .where(
        and(eq(driftEvents.workspaceId, workspaceId), eq(driftEvents.id, id)),
      )
      .limit(1);

    if (!existing) {
      return applyCookie(
        NextResponse.json(
          { error: `Drift event "${id}" not found.` },
          { status: 404 },
        ),
      );
    }

    const [[asset], partnerResults] = await Promise.all([
      db
        .select()
        .from(assets)
        .where(
          and(
            eq(assets.workspaceId, workspaceId),
            eq(assets.id, existing.assetId),
          ),
        )
        .limit(1),
      existing.affiliatePartnerId
        ? db
            .select()
            .from(affiliatePartners)
            .where(
              and(
                eq(affiliatePartners.workspaceId, workspaceId),
                eq(affiliatePartners.id, existing.affiliatePartnerId),
              ),
            )
            .limit(1)
        : Promise.resolve([]),
    ]);

    const partner = partnerResults[0] ?? null;
    const driftType = existing.driftType as DriftType;

    const fallbackNotice = [
      `COMPLIANCE REMEDIATION NOTICE — ${CLEARPATH_ENTITY.legalName} (${CLEARPATH_ENTITY.nmlsLabel})`,
      `Partner: ${partner?.name ?? 'Affiliate Partner'}`,
      `Asset Reference: ${asset?.assetCode ?? existing.assetId} (${asset?.title ?? 'Monitored Placement'})`,
      `Violation Category: ${DRIFT_TYPE_LABELS[driftType] ?? driftType} [${existing.severity}]`,
      '',
      `Observed Drift:`,
      existing.summary,
      '',
      `Required Action (4-Hour SLA):`,
      `Update live placement copy to match ClearPath Financial's current Rate Card and submit revised copy via ${partner ? `/partner/${partner.portalToken}` : 'your scoped Partner Compliance Portal'}.`,
    ].join('\n');

    const finalNoticeBody =
      (parsed.data.noticeBody && parsed.data.noticeBody.length > 0
        ? parsed.data.noticeBody
        : existing.remediationNoticeBody) || fallbackNotice;

    await db.transaction(async (tx) => {
      await tx
        .update(driftEvents)
        .set({
          status: DriftStatus.REMEDIATION_SENT,
          remediationNoticeBody: finalNoticeBody,
          remediationSentAt: nowIso,
          remediationSentBy: actorName,
        })
        .where(
          and(
            eq(driftEvents.workspaceId, workspaceId),
            eq(driftEvents.id, existing.id),
          ),
        );

      await appendAuditEvent(tx, workspaceId, {
        eventType: AuditEventType.REMEDIATION_NOTICE_SENT,
        actorName,
        actorRole,
        entityType: 'DRIFT_EVENT',
        entityId: existing.id,
        assetId: existing.assetId,
        summary: `Issued partner remediation notice for ${asset?.assetCode ?? existing.assetId}${partner ? ` (${partner.name})` : ''} — ${DRIFT_TYPE_LABELS[driftType] ?? driftType}`,
        payload: {
          driftId: existing.id,
          assetId: existing.assetId,
          assetCode: asset?.assetCode ?? null,
          affiliatePartnerId: existing.affiliatePartnerId ?? null,
          affiliatePartnerName: partner?.name ?? null,
          previousStatus: existing.status,
          newStatus: DriftStatus.REMEDIATION_SENT,
          noticeBodyLength: finalNoticeBody.length,
        },
        createdAt: nowIso,
      });
    });

    const driftEvent = mapDriftEventRowToDTO(
      {
        ...existing,
        status: DriftStatus.REMEDIATION_SENT,
        remediationNoticeBody: finalNoticeBody,
        remediationSentAt: nowIso,
        remediationSentBy: actorName,
      },
      asset ? new Map([[asset.id, asset]]) : undefined,
      partner ? new Map([[partner.id, partner]]) : undefined,
    );

    return applyCookie(NextResponse.json({ driftEvent }));
  } catch (err) {
    console.error('[POST /api/drift/[id]/remediate] error:', err);
    return NextResponse.json(
      { error: 'Failed to issue remediation notice.' },
      { status: 500 },
    );
  }
}
