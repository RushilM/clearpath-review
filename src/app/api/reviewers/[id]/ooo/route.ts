import { and, eq, inArray } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { ActorRoleSchema, AuditEventType } from '@/lib/domain/enums';
import { appendAuditEvent } from '@/lib/db/audit';
import { db } from '@/lib/db/client';
import { assets, reviewers } from '@/lib/db/schema';
import { resolveWorkspaceForRequest } from '@/lib/db/workspace';
import {
  OPEN_WORKLOAD_STATUSES,
  jsonError,
  loadReviewerWorkloads,
  parseJsonBody,
  toReviewerDTO,
} from '@/app/api/assets/_helpers';

export const runtime = 'nodejs';

const ToggleOooRequestSchema = z.object({
  isOoo: z.boolean(),
  actorName: z.string().trim().min(1).default('Maya Patel'),
  actorRole: ActorRoleSchema.default('COMPLIANCE_REVIEWER'),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id: rawId } = await context.params;
    const { workspaceId, applyCookie } = await resolveWorkspaceForRequest(request);

    const reviewerId = decodeURIComponent(rawId);

    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) {
      return applyCookie(parsedBody.response);
    }

    const validation = ToggleOooRequestSchema.safeParse(parsedBody.data);
    if (!validation.success) {
      return applyCookie(
        jsonError(
          400,
          'Invalid reviewer OOO update payload.',
          validation.error.flatten(),
        ),
      );
    }

    const { isOoo, actorName, actorRole } = validation.data;
    const { reviewerRows, openCountByReviewerId } = await loadReviewerWorkloads(
      db,
      workspaceId,
    );

    const targetReviewer = reviewerRows.find((r) => r.id === reviewerId);
    if (!targetReviewer) {
      return applyCookie(
        jsonError(404, `Reviewer "${reviewerId}" was not found in this workspace.`),
      );
    }

    const nowIso = new Date().toISOString();
    const reroutedAssetIds: string[] = [];
    const rerouteDetails: Array<{
      assetId: string;
      assetCode: string;
      fromReviewerId: string;
      toReviewerId: string;
      toReviewerName: string;
    }> = [];

    await db.transaction(async (tx) => {
      await tx
        .update(reviewers)
        .set({
          isOoo,
          updatedAt: nowIso,
        })
        .where(
          and(
            eq(reviewers.workspaceId, workspaceId),
            eq(reviewers.id, targetReviewer.id),
          ),
        );

      if (isOoo) {
        const assignedOpenAssets = await tx
          .select({
            id: assets.id,
            assetCode: assets.assetCode,
            slaDueAt: assets.slaDueAt,
          })
          .from(assets)
          .where(
            and(
              eq(assets.workspaceId, workspaceId),
              eq(assets.assignedTo, targetReviewer.id),
              inArray(assets.status, [...OPEN_WORKLOAD_STATUSES]),
            ),
          );

        const availablePeers = reviewerRows.filter(
          (r) => r.id !== targetReviewer.id && !r.isOoo,
        );
        const sameRolePeers = availablePeers.filter(
          (r) => r.role === targetReviewer.role,
        );
        const targetPool =
          sameRolePeers.length > 0 ? sameRolePeers : availablePeers;

        if (assignedOpenAssets.length > 0 && targetPool.length > 0) {
          // Sort by earliest SLA due so urgent reviews get first pick of peer capacity
          const sortedAssets = [...assignedOpenAssets].sort((a, b) => {
            const aDue = a.slaDueAt
              ? new Date(a.slaDueAt).getTime()
              : Number.MAX_SAFE_INTEGER;
            const bDue = b.slaDueAt
              ? new Date(b.slaDueAt).getTime()
              : Number.MAX_SAFE_INTEGER;
            return aDue - bDue || a.assetCode.localeCompare(b.assetCode);
          });

          for (const assetItem of sortedAssets) {
            const leastLoadedPeer = [...targetPool].sort((a, b) => {
              const loadA = openCountByReviewerId.get(a.id) ?? 0;
              const loadB = openCountByReviewerId.get(b.id) ?? 0;
              if (loadA !== loadB) return loadA - loadB;
              const utilA = a.maxCapacity > 0 ? loadA / a.maxCapacity : loadA;
              const utilB = b.maxCapacity > 0 ? loadB / b.maxCapacity : loadB;
              if (utilA !== utilB) return utilA - utilB;
              return a.id.localeCompare(b.id);
            })[0];

            if (!leastLoadedPeer) continue;

            await tx
              .update(assets)
              .set({
                assignedTo: leastLoadedPeer.id,
                updatedAt: nowIso,
              })
              .where(
                and(
                  eq(assets.workspaceId, workspaceId),
                  eq(assets.id, assetItem.id),
                ),
              );

            openCountByReviewerId.set(
              leastLoadedPeer.id,
              (openCountByReviewerId.get(leastLoadedPeer.id) ?? 0) + 1,
            );
            openCountByReviewerId.set(
              targetReviewer.id,
              Math.max(0, (openCountByReviewerId.get(targetReviewer.id) ?? 1) - 1),
            );

            reroutedAssetIds.push(assetItem.id);
            rerouteDetails.push({
              assetId: assetItem.id,
              assetCode: assetItem.assetCode,
              fromReviewerId: targetReviewer.id,
              toReviewerId: leastLoadedPeer.id,
              toReviewerName: leastLoadedPeer.name,
            });
          }
        }
      }

      const eventType =
        isOoo && reroutedAssetIds.length > 0
          ? AuditEventType.REVIEWER_OOO_REROUTED
          : AuditEventType.REVIEWER_OOO_TOGGLED;

      const summary = isOoo
        ? reroutedAssetIds.length > 0
          ? `Marked ${targetReviewer.name} Out of Office and immediately rerouted ${reroutedAssetIds.length} open review(s) to available peer capacity.`
          : `Marked ${targetReviewer.name} Out of Office (no open reviews required rerouting).`
        : `Marked ${targetReviewer.name} back online and available for review triage.`;

      await appendAuditEvent(tx, workspaceId, {
        eventType,
        actorName,
        actorRole,
        entityType: 'reviewer',
        entityId: targetReviewer.id,
        assetId: reroutedAssetIds[0] ?? null,
        summary,
        payload: {
          reviewerId: targetReviewer.id,
          reviewerName: targetReviewer.name,
          isOoo,
          reroutedCount: reroutedAssetIds.length,
          reroutedAssetIds,
          rerouteDetails,
        },
        createdAt: nowIso,
      });
    });

    const refreshedCount = openCountByReviewerId.get(targetReviewer.id) ?? 0;
    const updatedReviewerDto = toReviewerDTO(
      { ...targetReviewer, isOoo, updatedAt: nowIso },
      refreshedCount,
    );

    return applyCookie(
      NextResponse.json(
        {
          reviewer: updatedReviewerDto,
          reroutedCount: reroutedAssetIds.length,
          reroutedAssetIds,
        },
        { status: 200 },
      ),
    );
  } catch (err) {
    console.error('[PATCH /api/reviewers/[id]/ooo] unexpected error:', err);
    return jsonError(
      500,
      'Failed to update reviewer OOO status.',
      err instanceof Error ? err.message : undefined,
    );
  }
}
