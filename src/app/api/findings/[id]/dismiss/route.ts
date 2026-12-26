import { and, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import {
  AuditEventType,
  FindingStatus,
  Severity,
  type Channel,
  type EngineMode,
  type PartnerRiskRating,
  type Product,
} from '@/lib/domain/enums';
import { validateFindingDismissal } from '@/lib/domain/state-machine';
import {
  DismissFindingRequestSchema,
  type SecurityTelemetry,
} from '@/lib/domain/types';
import { appendAuditEvent } from '@/lib/db/audit';
import { db } from '@/lib/db/client';
import {
  affiliatePartners,
  assetVersions,
  assets,
  findings,
  rules,
} from '@/lib/db/schema';
import { resolveWorkspaceForRequest } from '@/lib/db/workspace';
import { computeRiskAndRouting } from '@/lib/engine/scoring';
import { safeJsonParse } from '@/lib/utils';
import {
  jsonError,
  loadAssetSummaryById,
  mapFindingRowToDTO,
  parseJsonBody,
  recomputeAffiliatePartnerHealth,
} from '@/app/api/assets/_helpers';

export const runtime = 'nodejs';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id: rawId } = await context.params;
    const { workspaceId, applyCookie } = await resolveWorkspaceForRequest(request);

    const decodedId = decodeURIComponent(rawId);

    const [findingRow] = await db
      .select()
      .from(findings)
      .where(
        and(eq(findings.workspaceId, workspaceId), eq(findings.id, decodedId)),
      )
      .limit(1);

    if (!findingRow) {
      return applyCookie(
        jsonError(404, `Finding "${decodedId}" was not found in this workspace.`),
      );
    }

    if (findingRow.status !== FindingStatus.OPEN) {
      return applyCookie(
        jsonError(
          409,
          `Finding ${findingRow.ruleId} is already ${findingRow.status} and cannot be dismissed again.`,
        ),
      );
    }

    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) {
      return applyCookie(parsedBody.response);
    }

    const validation = DismissFindingRequestSchema.safeParse(parsedBody.data);
    if (!validation.success) {
      return applyCookie(
        jsonError(
          400,
          'Invalid finding dismissal payload.',
          validation.error.flatten(),
        ),
      );
    }

    const { actorName, actorRole, rationaleCode, rationaleNote } =
      validation.data;
    const trimmedNote = rationaleNote.trim();

    const gateResult = validateFindingDismissal({
      ruleId: findingRow.ruleId,
      severity: findingRow.severity as Severity,
      actorRole,
      rationaleCode,
      rationaleNote: trimmedNote,
    });

    if (!gateResult.valid) {
      const statusCode =
        gateResult.code === 'ROLE_FORBIDDEN' ||
        gateResult.code === 'NON_WAIVABLE_RISK_ACCEPTANCE_FORBIDDEN'
          ? 403
          : 400;
      return applyCookie(
        jsonError(
          statusCode,
          gateResult.reason ?? 'Override Friction Gate blocked dismissal.',
          {
            code: gateResult.code,
            policy: gateResult.policy,
          },
        ),
      );
    }

    const [assetRows, versionFindings, versionRows, ruleRows] =
      await Promise.all([
        db
          .select()
          .from(assets)
          .where(
            and(
              eq(assets.workspaceId, workspaceId),
              eq(assets.id, findingRow.assetId),
            ),
          )
          .limit(1),
        db
          .select()
          .from(findings)
          .where(
            and(
              eq(findings.workspaceId, workspaceId),
              eq(findings.assetVersionId, findingRow.assetVersionId),
            ),
          ),
        db
          .select()
          .from(assetVersions)
          .where(
            and(
              eq(assetVersions.workspaceId, workspaceId),
              eq(assetVersions.id, findingRow.assetVersionId),
            ),
          )
          .limit(1),
        db
          .select()
          .from(rules)
          .where(
            and(
              eq(rules.workspaceId, workspaceId),
              eq(rules.id, findingRow.ruleId),
            ),
          )
          .limit(1),
      ]);

    const assetRow = assetRows[0] ?? null;
    const versionRow = versionRows[0] ?? null;
    const now = new Date();
    const nowIso = now.toISOString();

    let partnerRiskRating: PartnerRiskRating | null = null;
    if (assetRow?.affiliatePartnerId) {
      const [partner] = await db
        .select({ riskRating: affiliatePartners.riskRating })
        .from(affiliatePartners)
        .where(
          and(
            eq(affiliatePartners.workspaceId, workspaceId),
            eq(affiliatePartners.id, assetRow.affiliatePartnerId),
          ),
        )
        .limit(1);
      partnerRiskRating = (partner?.riskRating as PartnerRiskRating) ?? null;
    }

    const updatedFindingRow = {
      ...findingRow,
      status: FindingStatus.DISMISSED,
      dismissRationaleCode: rationaleCode,
      dismissRationaleNote: trimmedNote,
      dismissedBy: actorName,
      dismissedByRole: actorRole,
      dismissedAt: nowIso,
    };

    // Recompute asset risk score & tier if this finding belongs to the active current version.
    // Preserves TIER_2_LEGAL whenever any CRITICAL finding has been overridden!
    let nextRiskScore = assetRow?.riskScore ?? 0;
    let nextRiskTier = assetRow?.riskTier ?? 'TIER_1_ANALYST';
    let nextQaAuditSample = assetRow ? Boolean(assetRow.qaAuditSample) : false;
    let hasCriticalOverride = false;

    const isCurrentVersionFinding =
      assetRow !== null && assetRow.currentVersionId === findingRow.assetVersionId;

    if (assetRow && isCurrentVersionFinding) {
      const simulatedVersionFindings = versionFindings.map((f) =>
        f.id === findingRow.id ? updatedFindingRow : f,
      );

      hasCriticalOverride = simulatedVersionFindings.some(
        (f) =>
          f.status === FindingStatus.DISMISSED &&
          f.severity === Severity.CRITICAL,
      );

      const telemetry = safeJsonParse<SecurityTelemetry | null>(
        versionRow?.securityTelemetryJson,
        null,
      );

      const routing = computeRiskAndRouting({
        findings: simulatedVersionFindings.map((f) => ({
          ruleId: f.ruleId,
          severity: f.severity as Severity,
          status: f.status,
        })),
        channel: assetRow.channel as Channel,
        product: assetRow.product as Product,
        affiliateRiskRating: partnerRiskRating,
        hasCriticalOverride,
        expiresAt: assetRow.expiresAt,
        engineMode: versionRow?.engineMode as EngineMode | undefined,
        autoApproveBlocked: Boolean(telemetry?.cloakingBlockedTier0),
        assetId: assetRow.id,
        now,
      });

      nextRiskScore = routing.riskScore;
      nextRiskTier = routing.riskTier;
      nextQaAuditSample = routing.qaAuditSample;
    }

    await db.transaction(async (tx) => {
      await tx
        .update(findings)
        .set({
          status: FindingStatus.DISMISSED,
          dismissRationaleCode: rationaleCode,
          dismissRationaleNote: trimmedNote,
          dismissedBy: actorName,
          dismissedByRole: actorRole,
          dismissedAt: nowIso,
        })
        .where(
          and(
            eq(findings.workspaceId, workspaceId),
            eq(findings.id, findingRow.id),
          ),
        );

      if (assetRow && isCurrentVersionFinding) {
        await tx
          .update(assets)
          .set({
            riskScore: nextRiskScore,
            riskTier: nextRiskTier,
            qaAuditSample: nextQaAuditSample,
            updatedAt: nowIso,
          })
          .where(
            and(
              eq(assets.workspaceId, workspaceId),
              eq(assets.id, assetRow.id),
            ),
          );

        if (assetRow.affiliatePartnerId) {
          await recomputeAffiliatePartnerHealth(
            tx,
            workspaceId,
            assetRow.affiliatePartnerId,
            now,
          );
        }
      }

      await appendAuditEvent(tx, workspaceId, {
        eventType: AuditEventType.FINDING_DISMISSED,
        actorName,
        actorRole,
        entityType: 'finding',
        entityId: findingRow.id,
        assetId: findingRow.assetId,
        summary: `${actorName} (${actorRole}) dismissed ${findingRow.ruleId} (${findingRow.severity}) on ${assetRow?.assetCode ?? findingRow.assetId} with rationale ${rationaleCode}.`,
        payload: {
          findingId: findingRow.id,
          assetId: findingRow.assetId,
          assetCode: assetRow?.assetCode ?? null,
          assetVersionId: findingRow.assetVersionId,
          ruleId: findingRow.ruleId,
          severity: findingRow.severity,
          rationaleCode,
          rationaleNote: trimmedNote,
          hasCriticalOverride,
          newRiskScore: nextRiskScore,
          newRiskTier: nextRiskTier,
        },
        createdAt: nowIso,
      });
    });

    const ruleMap = new Map(ruleRows.map((r) => [r.id, r]));
    const updatedAssetSummary = assetRow
      ? await loadAssetSummaryById(db, workspaceId, assetRow.id)
      : null;

    return applyCookie(
      NextResponse.json(
        {
          finding: mapFindingRowToDTO(updatedFindingRow, ruleMap),
          asset: updatedAssetSummary,
        },
        { status: 200 },
      ),
    );
  } catch (err) {
    console.error('[PATCH /api/findings/[id]/dismiss] unexpected error:', err);
    return jsonError(
      500,
      'Failed to dismiss compliance finding.',
      err instanceof Error ? err.message : undefined,
    );
  }
}
