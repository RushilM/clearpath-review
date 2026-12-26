import { and, asc, eq, inArray } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import {
  ActorRole,
  AssetStatus,
  AuditEventType,
  DriftStatus,
  FindingStatus,
  RiskTier,
  Severity,
  type Product,
} from '@/lib/domain/enums';
import {
  computeSlaDueAt,
  validateAssetTransition,
} from '@/lib/domain/state-machine';
import {
  AssetTransitionRequestSchema,
  type AssetMetadata,
} from '@/lib/domain/types';
import { appendAuditEvent } from '@/lib/db/audit';
import { db } from '@/lib/db/client';
import {
  assetVersions,
  assets,
  driftEvents,
  findings,
  reviewers,
} from '@/lib/db/schema';
import { resolveWorkspaceForRequest } from '@/lib/db/workspace';
import { safeJsonParse } from '@/lib/utils';
import {
  addDaysIso,
  findAssetByIdOrCode,
  jsonError,
  loadAssetSummaryById,
  parseJsonBody,
  pickLeastLoadedReviewer,
  recomputeAffiliatePartnerHealth,
} from '@/app/api/assets/_helpers';

export const runtime = 'nodejs';

function resolveAuditEventTypeForStatus(toStatus: AssetStatus): AuditEventType {
  switch (toStatus) {
    case AssetStatus.APPROVED:
      return AuditEventType.ASSET_APPROVED;
    case AssetStatus.CHANGES_REQUESTED:
      return AuditEventType.ASSET_CHANGES_REQUESTED;
    case AssetStatus.ESCALATED_LEGAL:
      return AuditEventType.ASSET_ESCALATED_LEGAL;
    case AssetStatus.REJECTED:
      return AuditEventType.ASSET_REJECTED;
    case AssetStatus.EXPIRED:
      return AuditEventType.ASSET_EXPIRED;
    case AssetStatus.STALE_RATE_DRIFT:
      return AuditEventType.ASSET_MARKED_STALE;
    default:
      return AuditEventType.ASSET_TRANSITIONED;
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id: rawId } = await context.params;
    const { workspaceId, applyCookie } = await resolveWorkspaceForRequest(request);

    const decodedId = decodeURIComponent(rawId);
    const assetRow = await findAssetByIdOrCode(db, workspaceId, decodedId);

    if (!assetRow) {
      return applyCookie(
        jsonError(404, `Asset "${decodedId}" was not found in this workspace.`),
      );
    }

    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) {
      return applyCookie(parsedBody.response);
    }

    const validation = AssetTransitionRequestSchema.safeParse(parsedBody.data);
    if (!validation.success) {
      return applyCookie(
        jsonError(
          400,
          'Invalid asset status transition payload.',
          validation.error.flatten(),
        ),
      );
    }

    const { toStatus, actorName, actorRole, note, checklistAttestations } =
      validation.data;
    const trimmedNote = note?.trim() ?? '';

    if (toStatus === AssetStatus.REJECTED && trimmedNote.length < 15) {
      return applyCookie(
        jsonError(
          400,
          'Formal rejection requires a documented reason of at least 15 characters.',
          { minLength: 15, actualLength: trimmedNote.length },
        ),
      );
    }

    const [versionFindings, versionRows, currentAssigneeRows] =
      await Promise.all([
        assetRow.currentVersionId
          ? db
              .select()
              .from(findings)
              .where(
                and(
                  eq(findings.workspaceId, workspaceId),
                  eq(findings.assetVersionId, assetRow.currentVersionId),
                ),
              )
          : Promise.resolve([]),
        db
          .select()
          .from(assetVersions)
          .where(
            and(
              eq(assetVersions.workspaceId, workspaceId),
              eq(assetVersions.assetId, assetRow.id),
            ),
          )
          .orderBy(asc(assetVersions.versionNumber)),
        assetRow.assignedTo
          ? db
              .select()
              .from(reviewers)
              .where(
                and(
                  eq(reviewers.workspaceId, workspaceId),
                  eq(reviewers.id, assetRow.assignedTo),
                ),
              )
              .limit(1)
          : Promise.resolve([]),
      ]);

    const openCriticalCount = versionFindings.filter(
      (f) => f.status === FindingStatus.OPEN && f.severity === Severity.CRITICAL,
    ).length;

    const hasCriticalOverride = versionFindings.some(
      (f) =>
        f.status === FindingStatus.DISMISSED && f.severity === Severity.CRITICAL,
    );

    const transitionCheck = validateAssetTransition({
      fromStatus: assetRow.status as AssetStatus,
      toStatus,
      actorRole,
      riskTier: assetRow.riskTier as RiskTier,
      openCriticalCount,
      hasCriticalOverride,
    });

    if (!transitionCheck.allowed) {
      const statusCode =
        transitionCheck.code === 'ROLE_FORBIDDEN' ||
        transitionCheck.code === 'LEGAL_APPROVAL_REQUIRED'
          ? 403
          : 409;
      return applyCookie(
        jsonError(statusCode, transitionCheck.reason ?? 'Transition blocked.', {
          code: transitionCheck.code,
          fromStatus: assetRow.status,
          toStatus,
        }),
      );
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const currentVersion =
      versionRows.find((v) => v.id === assetRow.currentVersionId) ??
      versionRows[versionRows.length - 1] ??
      null;
    const currentVersionNumber = currentVersion?.versionNumber ?? 1;

    const existingMeta = safeJsonParse<AssetMetadata>(assetRow.metadataJson, {});
    let nextMetadata: AssetMetadata = { ...existingMeta };
    if (checklistAttestations) {
      nextMetadata = {
        ...nextMetadata,
        checklistAttestations: {
          ...checklistAttestations,
          attestedBy: checklistAttestations.attestedBy ?? actorName,
          attestedAt: checklistAttestations.attestedAt ?? nowIso,
        },
      };
    }

    let nextSlaDueAt = assetRow.slaDueAt;
    let nextSlaPausedAt = assetRow.slaPausedAt;
    let nextRiskTier = assetRow.riskTier as RiskTier;
    let nextAssignedTo = assetRow.assignedTo;

    if (transitionCheck.shouldPauseSla) {
      nextSlaPausedAt = nowIso;
    } else if (transitionCheck.shouldResumeSla) {
      if (assetRow.slaPausedAt && assetRow.slaDueAt) {
        const pausedMs =
          now.getTime() - new Date(assetRow.slaPausedAt).getTime();
        const shiftedMs =
          new Date(assetRow.slaDueAt).getTime() + Math.max(0, pausedMs);
        nextSlaDueAt = new Date(shiftedMs).toISOString();
      }
      nextSlaPausedAt = null;
    } else if (transitionCheck.shouldResetSlaToDrift) {
      nextSlaDueAt = computeSlaDueAt(
        {
          riskTier: nextRiskTier,
          product: assetRow.product as Product,
          status: AssetStatus.STALE_RATE_DRIFT,
        },
        now,
      ).toISOString();
      nextSlaPausedAt = null;
    }

    if (toStatus === AssetStatus.ESCALATED_LEGAL) {
      nextRiskTier = RiskTier.TIER_2_LEGAL;
      const currentAssignee = currentAssigneeRows[0] ?? null;
      if (
        !currentAssignee ||
        currentAssignee.isOoo ||
        currentAssignee.role !== ActorRole.LEGAL_APPROVER
      ) {
        const legalReviewer = await pickLeastLoadedReviewer(
          db,
          workspaceId,
          RiskTier.TIER_2_LEGAL,
        );
        if (legalReviewer) {
          nextAssignedTo = legalReviewer.id;
        }
      }
      nextSlaPausedAt = null;
      nextSlaDueAt = computeSlaDueAt(
        {
          riskTier: RiskTier.TIER_2_LEGAL,
          product: assetRow.product as Product,
          status: AssetStatus.ESCALATED_LEGAL,
        },
        now,
      ).toISOString();
    }

    let nextApprovedVersionId = assetRow.approvedVersionId;
    let nextApprovedAt = assetRow.approvedAt;
    let nextApprovedBy = assetRow.approvedBy;
    let nextFirstPassApproved = Boolean(assetRow.firstPassApproved);
    let nextExpiresAt = assetRow.expiresAt;

    if (toStatus === AssetStatus.APPROVED) {
      nextApprovedVersionId = assetRow.currentVersionId;
      nextApprovedAt = nowIso;
      nextApprovedBy = actorName;
      nextFirstPassApproved =
        currentVersionNumber === 1 && assetRow.revisionCount === 0;
      nextSlaPausedAt = null;
      if (
        !nextExpiresAt ||
        Number.isNaN(new Date(nextExpiresAt).getTime()) ||
        new Date(nextExpiresAt).getTime() <= now.getTime()
      ) {
        nextExpiresAt = addDaysIso(now, 90);
      }
    }

    let resolvedDriftIds: string[] = [];

    await db.transaction(async (tx) => {
      await tx
        .update(assets)
        .set({
          status: toStatus,
          riskTier: nextRiskTier,
          assignedTo: nextAssignedTo,
          approvedVersionId: nextApprovedVersionId,
          approvedAt: nextApprovedAt,
          approvedBy: nextApprovedBy,
          firstPassApproved: nextFirstPassApproved,
          slaDueAt: nextSlaDueAt,
          slaPausedAt: nextSlaPausedAt,
          expiresAt: nextExpiresAt,
          metadataJson: JSON.stringify(nextMetadata),
          updatedAt: nowIso,
        })
        .where(
          and(eq(assets.workspaceId, workspaceId), eq(assets.id, assetRow.id)),
        );

      if (toStatus === AssetStatus.APPROVED) {
        const openDrifts = await tx
          .select({ id: driftEvents.id })
          .from(driftEvents)
          .where(
            and(
              eq(driftEvents.workspaceId, workspaceId),
              eq(driftEvents.assetId, assetRow.id),
              inArray(driftEvents.status, [
                DriftStatus.OPEN,
                DriftStatus.REMEDIATION_SENT,
              ]),
            ),
          );

        if (openDrifts.length > 0) {
          resolvedDriftIds = openDrifts.map((d) => d.id);
          await tx
            .update(driftEvents)
            .set({
              status: DriftStatus.RESOLVED,
              resolvedAt: nowIso,
            })
            .where(
              and(
                eq(driftEvents.workspaceId, workspaceId),
                inArray(driftEvents.id, resolvedDriftIds),
              ),
            );
        }

        if (assetRow.affiliatePartnerId) {
          await recomputeAffiliatePartnerHealth(
            tx,
            workspaceId,
            assetRow.affiliatePartnerId,
            now,
          );
        }
      }

      const eventType = resolveAuditEventTypeForStatus(toStatus);
      const summaryParts = [
        `Transitioned ${assetRow.assetCode} from ${assetRow.status} to ${toStatus} (v${currentVersionNumber})`,
      ];
      if (resolvedDriftIds.length > 0) {
        summaryParts.push(
          `remediated ${resolvedDriftIds.length} linked drift alert(s)`,
        );
      }
      if (trimmedNote) {
        summaryParts.push(`note: "${trimmedNote.slice(0, 140)}"`);
      }

      await appendAuditEvent(tx, workspaceId, {
        eventType,
        actorName,
        actorRole,
        entityType: 'asset',
        entityId: assetRow.id,
        assetId: assetRow.id,
        summary: `${summaryParts.join('; ')}.`,
        payload: {
          assetCode: assetRow.assetCode,
          fromStatus: assetRow.status,
          toStatus,
          versionId: assetRow.currentVersionId,
          versionNumber: currentVersionNumber,
          approvedVersionId: nextApprovedVersionId,
          firstPassApproved: nextFirstPassApproved,
          note: trimmedNote || null,
          checklistAttestations: nextMetadata.checklistAttestations ?? null,
          resolvedDriftIds,
          hasCriticalOverride,
        },
        createdAt: nowIso,
      });
    });

    const updatedSummary = await loadAssetSummaryById(
      db,
      workspaceId,
      assetRow.id,
    );

    return applyCookie(
      NextResponse.json({ asset: updatedSummary }, { status: 200 }),
    );
  } catch (err) {
    console.error('[POST /api/assets/[id]/transition] unexpected error:', err);
    return jsonError(
      500,
      'Failed to transition asset status.',
      err instanceof Error ? err.message : undefined,
    );
  }
}
