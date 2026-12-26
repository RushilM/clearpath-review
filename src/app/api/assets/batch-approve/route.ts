import { and, eq, inArray } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  ActorRole,
  ActorRoleSchema,
  AssetStatus,
  AuditEventType,
  FindingStatus,
  RiskTier,
  Severity,
} from '@/lib/domain/enums';
import { validateAssetTransition } from '@/lib/domain/state-machine';
import type { AssetMetadata } from '@/lib/domain/types';
import { appendAuditEvent } from '@/lib/db/audit';
import { db } from '@/lib/db/client';
import {
  assetVersions,
  assets,
  findings,
  type FindingRow,
} from '@/lib/db/schema';
import { resolveWorkspaceForRequest } from '@/lib/db/workspace';
import { safeJsonParse } from '@/lib/utils';
import {
  addDaysIso,
  jsonError,
  parseJsonBody,
} from '@/app/api/assets/_helpers';

export const runtime = 'nodejs';

const BatchApproveRequestSchema = z.object({
  assetIds: z
    .array(z.string().trim().min(1))
    .min(1, 'Select at least one Tier-0 asset to batch-approve.'),
  actorName: z.string().trim().min(1, 'Actor name is required.'),
  actorRole: ActorRoleSchema,
});

const BLOCKING_SEVERITIES = new Set<string>([
  Severity.CRITICAL,
  Severity.HIGH,
  Severity.MEDIUM,
]);

export async function POST(request: Request) {
  try {
    const { workspaceId, applyCookie } = await resolveWorkspaceForRequest(request);

    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) {
      return applyCookie(parsedBody.response);
    }

    const validation = BatchApproveRequestSchema.safeParse(parsedBody.data);
    if (!validation.success) {
      return applyCookie(
        jsonError(
          400,
          'Invalid batch approval request payload.',
          validation.error.flatten(),
        ),
      );
    }

    const { assetIds, actorName, actorRole } = validation.data;

    if (
      actorRole !== ActorRole.COMPLIANCE_REVIEWER &&
      actorRole !== ActorRole.LEGAL_APPROVER &&
      actorRole !== ActorRole.SYSTEM
    ) {
      return applyCookie(
        jsonError(
          403,
          `Role ${actorRole} is not permitted to batch-approve Tier-0 assets. Switch to Compliance or Legal.`,
        ),
      );
    }

    const uniqueIds = Array.from(new Set(assetIds));
    const assetRows = await db
      .select()
      .from(assets)
      .where(
        and(
          eq(assets.workspaceId, workspaceId),
          inArray(assets.id, uniqueIds),
        ),
      );

    if (assetRows.length === 0) {
      return applyCookie(
        jsonError(404, 'None of the requested assets were found in this workspace.'),
      );
    }

    const versionIds = assetRows
      .map((a) => a.currentVersionId)
      .filter((id): id is string => Boolean(id));

    const [versionRows, findingRows] = await Promise.all([
      versionIds.length > 0
        ? db
            .select()
            .from(assetVersions)
            .where(
              and(
                eq(assetVersions.workspaceId, workspaceId),
                inArray(assetVersions.id, versionIds),
              ),
            )
        : Promise.resolve([]),
      versionIds.length > 0
        ? db
            .select()
            .from(findings)
            .where(
              and(
                eq(findings.workspaceId, workspaceId),
                inArray(findings.assetVersionId, versionIds),
              ),
            )
        : Promise.resolve([]),
    ]);

    const versionById = new Map(versionRows.map((v) => [v.id, v]));
    const findingsByVersionId = new Map<string, FindingRow[]>();
    for (const f of findingRows) {
      const list = findingsByVersionId.get(f.assetVersionId);
      if (list) list.push(f);
      else findingsByVersionId.set(f.assetVersionId, [f]);
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const approvedIds: string[] = [];
    const skipped: Array<{ id: string; reason: string }> = [];

    const eligibleRows: Array<{
      row: (typeof assetRows)[number];
      versionNumber: number;
    }> = [];

    for (const row of assetRows) {
      const verFindings = row.currentVersionId
        ? (findingsByVersionId.get(row.currentVersionId) ?? [])
        : [];
      const openFindings = verFindings.filter(
        (f) => f.status === FindingStatus.OPEN,
      );
      const openCriticalCount = openFindings.filter(
        (f) => f.severity === Severity.CRITICAL,
      ).length;
      const openBlockingCount = openFindings.filter((f) =>
        BLOCKING_SEVERITIES.has(f.severity),
      ).length;
      const hasCriticalOverride = verFindings.some(
        (f) =>
          f.status === FindingStatus.DISMISSED &&
          f.severity === Severity.CRITICAL,
      );

      if (row.status !== AssetStatus.IN_REVIEW) {
        skipped.push({
          id: row.id,
          reason: `Asset ${row.assetCode} is in status ${row.status}, not IN_REVIEW.`,
        });
        continue;
      }

      if (row.riskTier !== RiskTier.TIER_0_FAST_TRACK) {
        skipped.push({
          id: row.id,
          reason: `Asset ${row.assetCode} is ${row.riskTier}; only TIER_0_FAST_TRACK assets are eligible for batch approval.`,
        });
        continue;
      }

      if (openBlockingCount > 0) {
        skipped.push({
          id: row.id,
          reason: `Asset ${row.assetCode} has ${openBlockingCount} open CRITICAL/HIGH/MEDIUM finding(s).`,
        });
        continue;
      }

      const transitionCheck = validateAssetTransition({
        fromStatus: row.status as AssetStatus,
        toStatus: AssetStatus.APPROVED,
        actorRole,
        riskTier: row.riskTier as RiskTier,
        openCriticalCount,
        hasCriticalOverride,
        isBatchApprove: true,
      });

      if (!transitionCheck.allowed) {
        skipped.push({
          id: row.id,
          reason: transitionCheck.reason ?? 'Transition not allowed.',
        });
        continue;
      }

      const currentVersion = row.currentVersionId
        ? versionById.get(row.currentVersionId)
        : undefined;
      eligibleRows.push({
        row,
        versionNumber: currentVersion?.versionNumber ?? 1,
      });
    }

    if (eligibleRows.length === 0) {
      return applyCookie(
        jsonError(
          400,
          'No eligible Tier-0 Fast-Track assets to batch-approve.',
          { skipped },
        ),
      );
    }

    await db.transaction(async (tx) => {
      for (const { row, versionNumber } of eligibleRows) {
        const firstPassApproved = versionNumber === 1 && row.revisionCount === 0;
        const existingMeta = safeJsonParse<AssetMetadata>(row.metadataJson, {});
        const updatedMeta: AssetMetadata = {
          ...existingMeta,
          autoTriaged: true,
        };
        const resolvedExpiry =
          row.expiresAt && new Date(row.expiresAt).getTime() > now.getTime()
            ? row.expiresAt
            : addDaysIso(now, 90);

        await tx
          .update(assets)
          .set({
            status: AssetStatus.APPROVED,
            approvedVersionId: row.currentVersionId,
            approvedAt: nowIso,
            approvedBy: actorName,
            firstPassApproved,
            slaPausedAt: null,
            expiresAt: resolvedExpiry,
            metadataJson: JSON.stringify(updatedMeta),
            updatedAt: nowIso,
          })
          .where(
            and(eq(assets.workspaceId, workspaceId), eq(assets.id, row.id)),
          );

        await appendAuditEvent(tx, workspaceId, {
          eventType: AuditEventType.ASSET_BATCH_APPROVED,
          actorName,
          actorRole,
          entityType: 'asset',
          entityId: row.id,
          assetId: row.id,
          summary: `Tier-0 Fast-Track batch-approved ${row.assetCode} (${row.title}) v${versionNumber}.`,
          payload: {
            assetCode: row.assetCode,
            approvedVersionId: row.currentVersionId,
            versionNumber,
            riskScore: row.riskScore,
            riskTier: row.riskTier,
            firstPassApproved,
            autoTriaged: true,
            qaAuditSample: Boolean(row.qaAuditSample),
            batchSize: eligibleRows.length,
          },
          createdAt: nowIso,
        });

        approvedIds.push(row.id);
      }
    });

    return applyCookie(
      NextResponse.json(
        {
          approvedCount: approvedIds.length,
          approvedIds,
          ...(skipped.length > 0 ? { skipped } : {}),
        },
        { status: 200 },
      ),
    );
  } catch (err) {
    console.error('[POST /api/assets/batch-approve] unexpected error:', err);
    return jsonError(
      500,
      'Failed to batch-approve Tier-0 assets.',
      err instanceof Error ? err.message : undefined,
    );
  }
}
