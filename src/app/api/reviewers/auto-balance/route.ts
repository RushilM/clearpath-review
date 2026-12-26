import { and, eq, inArray } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  ActorRole,
  ActorRoleSchema,
  AssetStatus,
  AuditEventType,
  RiskTier,
} from '@/lib/domain/enums';
import { appendAuditEvent } from '@/lib/db/audit';
import { db } from '@/lib/db/client';
import { assets, type ReviewerRow } from '@/lib/db/schema';
import { resolveWorkspaceForRequest } from '@/lib/db/workspace';
import {
  OPEN_WORKLOAD_STATUSES,
  jsonError,
  loadReviewerWorkloads,
  loadWorkspaceReviewers,
} from '@/app/api/assets/_helpers';

export const runtime = 'nodejs';

const AutoBalanceRequestSchema = z
  .object({
    actorName: z.string().trim().min(1).optional().default('Maya Patel'),
    actorRole: ActorRoleSchema.optional().default('COMPLIANCE_REVIEWER'),
  })
  .optional();

interface BalanceItem {
  id: string;
  assetCode: string;
  assignedTo: string | null;
  slaDueAt: string | null;
}

interface BalanceMove {
  assetId: string;
  assetCode: string;
  fromReviewerId: string | null;
  toReviewerId: string;
  toReviewerName: string;
}

/**
 * Evenly distributes a set of open assets across a pool of available reviewers
 * with minimal churn (keeps balanced assignments intact, moves only excess/OOO/unassigned).
 */
function planBalancedAssignments(
  items: BalanceItem[],
  pool: ReviewerRow[],
  globalLoadMap: Map<string, number>,
): BalanceMove[] {
  if (items.length === 0 || pool.length === 0) return [];

  const poolIds = new Set(pool.map((r) => r.id));
  const poolById = new Map(pool.map((r) => [r.id, r]));
  const moves: BalanceMove[] = [];

  // Track current owner per item in this partition
  const ownerByItemId = new Map<string, string | null>(
    items.map((item) => [item.id, item.assignedTo]),
  );

  // Sort deterministically by SLA urgency then assetCode
  const sortedItems = [...items].sort((a, b) => {
    const aDue = a.slaDueAt
      ? new Date(a.slaDueAt).getTime()
      : Number.MAX_SAFE_INTEGER;
    const bDue = b.slaDueAt
      ? new Date(b.slaDueAt).getTime()
      : Number.MAX_SAFE_INTEGER;
    return aDue - bDue || a.assetCode.localeCompare(b.assetCode);
  });

  const pickLeastLoadedInPool = (): ReviewerRow => {
    return [...pool].sort((a, b) => {
      const loadA = globalLoadMap.get(a.id) ?? 0;
      const loadB = globalLoadMap.get(b.id) ?? 0;
      if (loadA !== loadB) return loadA - loadB;
      return a.id.localeCompare(b.id);
    })[0];
  };

  // Pass 1: Reassign any item currently unassigned or assigned outside the target available pool
  for (const item of sortedItems) {
    const currentOwner = ownerByItemId.get(item.id) ?? null;
    if (!currentOwner || !poolIds.has(currentOwner)) {
      const target = pickLeastLoadedInPool();
      if (currentOwner && globalLoadMap.has(currentOwner)) {
        globalLoadMap.set(
          currentOwner,
          Math.max(0, (globalLoadMap.get(currentOwner) ?? 1) - 1),
        );
      }
      globalLoadMap.set(target.id, (globalLoadMap.get(target.id) ?? 0) + 1);
      ownerByItemId.set(item.id, target.id);
      moves.push({
        assetId: item.id,
        assetCode: item.assetCode,
        fromReviewerId: currentOwner,
        toReviewerId: target.id,
        toReviewerName: target.name,
      });
    }
  }

  // Pass 2: Smooth out imbalances within this pool until max - min <= 1
  if (pool.length >= 2) {
    const maxSteps = items.length + 2;
    for (let step = 0; step < maxSteps; step += 1) {
      const sortedByLoad = [...pool].sort((a, b) => {
        const loadA = globalLoadMap.get(a.id) ?? 0;
        const loadB = globalLoadMap.get(b.id) ?? 0;
        if (loadA !== loadB) return loadB - loadA;
        return a.id.localeCompare(b.id);
      });

      const heaviest = sortedByLoad[0];
      const lightest = sortedByLoad[sortedByLoad.length - 1];
      const maxLoad = globalLoadMap.get(heaviest.id) ?? 0;
      const minLoad = globalLoadMap.get(lightest.id) ?? 0;

      if (maxLoad - minLoad <= 1) {
        break;
      }

      // Pick a movable item from this partition owned by `heaviest`
      // (prefer least urgent SLA so urgent active work stays undisturbed)
      const movable = [...sortedItems]
        .reverse()
        .find((item) => ownerByItemId.get(item.id) === heaviest.id);

      if (!movable) {
        break;
      }

      const prevOwner = ownerByItemId.get(movable.id) ?? null;
      globalLoadMap.set(heaviest.id, Math.max(0, maxLoad - 1));
      globalLoadMap.set(lightest.id, minLoad + 1);
      ownerByItemId.set(movable.id, lightest.id);

      const existingMoveIdx = moves.findIndex((m) => m.assetId === movable.id);
      const nextTarget = poolById.get(lightest.id);
      if (!nextTarget) {
        break;
      }
      if (existingMoveIdx !== -1) {
        moves[existingMoveIdx] = {
          ...moves[existingMoveIdx],
          toReviewerId: nextTarget.id,
          toReviewerName: nextTarget.name,
        };
      } else {
        moves.push({
          assetId: movable.id,
          assetCode: movable.assetCode,
          fromReviewerId: prevOwner,
          toReviewerId: nextTarget.id,
          toReviewerName: nextTarget.name,
        });
      }
    }
  }

  return moves.filter((m) => m.fromReviewerId !== m.toReviewerId);
}

export async function POST(request: Request) {
  try {
    const { workspaceId, applyCookie } = await resolveWorkspaceForRequest(request);

    let rawBody: unknown = undefined;
    try {
      const text = await request.text();
      if (text.trim().length > 0) {
        rawBody = JSON.parse(text);
      }
    } catch {
      return applyCookie(jsonError(400, 'Invalid JSON request body.'));
    }

    const validation = AutoBalanceRequestSchema.safeParse(rawBody);
    if (!validation.success) {
      return applyCookie(
        jsonError(
          400,
          'Invalid auto-balance request payload.',
          validation.error.flatten(),
        ),
      );
    }

    const actorName = validation.data?.actorName ?? 'Maya Patel';
    const actorRole = validation.data?.actorRole ?? ActorRole.COMPLIANCE_REVIEWER;

    const [{ reviewerRows, openCountByReviewerId }, openAssets] =
      await Promise.all([
        loadReviewerWorkloads(db, workspaceId),
        db
          .select({
            id: assets.id,
            assetCode: assets.assetCode,
            status: assets.status,
            riskTier: assets.riskTier,
            assignedTo: assets.assignedTo,
            slaDueAt: assets.slaDueAt,
          })
          .from(assets)
          .where(
            and(
              eq(assets.workspaceId, workspaceId),
              inArray(assets.status, [...OPEN_WORKLOAD_STATUSES]),
            ),
          ),
      ]);

    const availableReviewers = reviewerRows.filter((r) => !r.isOoo);
    if (availableReviewers.length === 0) {
      return applyCookie(
        jsonError(
          409,
          'All reviewers are currently marked Out of Office. Bring at least one reviewer online before auto-balancing.',
        ),
      );
    }

    const legalPool = availableReviewers.filter(
      (r) => r.role === ActorRole.LEGAL_APPROVER,
    );
    const analystPool = availableReviewers.filter(
      (r) => r.role === ActorRole.COMPLIANCE_REVIEWER,
    );

    const legalItems: BalanceItem[] = [];
    const analystItems: BalanceItem[] = [];

    for (const a of openAssets) {
      const item: BalanceItem = {
        id: a.id,
        assetCode: a.assetCode,
        assignedTo: a.assignedTo,
        slaDueAt: a.slaDueAt,
      };
      if (
        a.status === AssetStatus.ESCALATED_LEGAL ||
        a.riskTier === RiskTier.TIER_2_LEGAL
      ) {
        legalItems.push(item);
      } else {
        analystItems.push(item);
      }
    }

    const moves: BalanceMove[] = [];
    const workingLoadMap = new Map(openCountByReviewerId);

    if (legalPool.length > 0 && analystPool.length > 0) {
      moves.push(
        ...planBalancedAssignments(legalItems, legalPool, workingLoadMap),
      );
      moves.push(
        ...planBalancedAssignments(analystItems, analystPool, workingLoadMap),
      );
    } else {
      // Fallback: one role pool is completely OOO -> balance all open work across all available reviewers
      moves.push(
        ...planBalancedAssignments(
          [...legalItems, ...analystItems],
          availableReviewers,
          workingLoadMap,
        ),
      );
    }

    const nowIso = new Date().toISOString();

    await db.transaction(async (tx) => {
      for (const move of moves) {
        await tx
          .update(assets)
          .set({
            assignedTo: move.toReviewerId,
            updatedAt: nowIso,
          })
          .where(
            and(
              eq(assets.workspaceId, workspaceId),
              eq(assets.id, move.assetId),
            ),
          );
      }

      if (moves.length > 0) {
        await appendAuditEvent(tx, workspaceId, {
          eventType: AuditEventType.QUEUE_AUTO_BALANCED,
          actorName,
          actorRole,
          entityType: 'workspace',
          entityId: workspaceId,
          assetId: moves[0]?.assetId ?? null,
          summary: `Auto-balanced review queue across available non-OOO reviewers (${moves.length} open asset(s) reassigned).`,
          payload: {
            movedCount: moves.length,
            moves,
          },
          createdAt: nowIso,
        });
      }
    });

    const refreshedReviewers = await loadWorkspaceReviewers(db, workspaceId);

    return applyCookie(
      NextResponse.json(
        {
          movedCount: moves.length,
          moves,
          reviewers: refreshedReviewers,
        },
        { status: 200 },
      ),
    );
  } catch (err) {
    console.error('[POST /api/reviewers/auto-balance] unexpected error:', err);
    return jsonError(
      500,
      'Failed to auto-balance review queue.',
      err instanceof Error ? err.message : undefined,
    );
  }
}
