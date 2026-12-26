import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  ActorRoleSchema,
  AssetStatus,
  AuditEventType,
  RiskTier,
  type Product,
} from '@/lib/domain/enums';
import { computeSlaDueAt } from '@/lib/domain/state-machine';
import type { AssetMetadata } from '@/lib/domain/types';
import { appendAuditEvent } from '@/lib/db/audit';
import { db } from '@/lib/db/client';
import {
  affiliatePartners,
  assetVersions,
  assets,
  rateCardEntries,
  rules,
} from '@/lib/db/schema';
import { resolveWorkspaceForRequest } from '@/lib/db/workspace';
import { runComplianceAnalysis } from '@/lib/engine/analyzer';
import { parseLegacyTrackerCsv } from '@/lib/engine/csv-import';
import {
  addDaysIso,
  formatAssetCode,
  getNextAssetSequenceNumber,
  insertDraftFindings,
  jsonError,
  loadReviewerWorkloads,
  matchAffiliatePartner,
  parseJsonBody,
  pickLeastLoadedFromPool,
} from '@/app/api/assets/_helpers';

export const runtime = 'nodejs';

const ImportCsvRequestSchema = z.object({
  csvText: z.string().min(1, 'CSV content is required.'),
  commit: z.boolean().optional().default(false),
  actorName: z.string().trim().min(1).optional().default('Maya Patel'),
  actorRole: ActorRoleSchema.optional().default('COMPLIANCE_REVIEWER'),
});

export async function POST(request: Request) {
  try {
    const { workspaceId, applyCookie } = await resolveWorkspaceForRequest(request);

    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) {
      return applyCookie(parsedBody.response);
    }

    const validation = ImportCsvRequestSchema.safeParse(parsedBody.data);
    if (!validation.success) {
      return applyCookie(
        jsonError(
          400,
          'Invalid CSV import request payload.',
          validation.error.flatten(),
        ),
      );
    }

    const { csvText, commit, actorName, actorRole } = validation.data;
    const parsedCsv = parseLegacyTrackerCsv(csvText);

    if (parsedCsv.rows.length === 0) {
      return applyCookie(
        jsonError(
          400,
          parsedCsv.errors[0] ?? 'No valid rows found in the provided CSV.',
          { errors: parsedCsv.errors },
        ),
      );
    }

    const [rateCardRows, ruleRows, partnerRows] = await Promise.all([
      db
        .select()
        .from(rateCardEntries)
        .where(eq(rateCardEntries.workspaceId, workspaceId)),
      db.select().from(rules).where(eq(rules.workspaceId, workspaceId)),
      db
        .select()
        .from(affiliatePartners)
        .where(eq(affiliatePartners.workspaceId, workspaceId)),
    ]);

    const rateCardByProduct = new Map(
      rateCardRows.map((rc) => [rc.product as Product, rc]),
    );

    const now = new Date();
    const nowIso = now.toISOString();

    // Run deterministic compliance analysis on every parsed row against workspace live rules & rate cards
    const analyzedRows = await Promise.all(
      parsedCsv.rows.map(async (item) => {
        const matchedPartner = matchAffiliatePartner(partnerRows, {
          partnerName: item.partnerName,
        });
        const rawCopy = item.rawContent.trim() || item.title;
        const analysis = await runComplianceAnalysis({
          mode: 'preflight',
          product: item.product,
          channel: item.channel,
          contentFormat: item.contentFormat,
          rawContent: rawCopy,
          metadata: item.metadata,
          channelFields: item.channelFields,
          rateCard: rateCardByProduct.get(item.product) ?? null,
          activeRules: ruleRows,
          affiliatePartner: matchedPartner,
          now,
        });

        return {
          item,
          rawCopy,
          matchedPartner,
          analysis,
        };
      }),
    );

    if (!commit) {
      return applyCookie(
        NextResponse.json(
          {
            rows: analyzedRows.map(({ item, matchedPartner, analysis }) => ({
              rowIndex: item.rowIndex,
              externalRef: item.externalRef,
              title: item.title,
              product: item.product,
              rawProduct: item.rawProduct,
              channel: item.channel,
              rawChannel: item.rawChannel,
              submitter: item.submitter,
              targetLaunchDate: item.targetLaunchDate,
              partnerName: matchedPartner?.name ?? item.partnerName,
              warnings: item.warnings,
              missingFields: item.missingFields,
              riskScore: analysis.riskScore,
              riskTier: analysis.riskTier,
              findingCount: analysis.findings.length,
              findings: analysis.findings.map((f) => ({
                ruleId: f.ruleId,
                severity: f.severity,
                title: f.title,
                statutoryCitation: f.statutoryCitation,
              })),
              rawContent: item.rawContent,
            })),
            totalRows: parsedCsv.totalRows,
            warningCount: parsedCsv.warningCount,
            errors: parsedCsv.errors,
          },
          { status: 200 },
        ),
      );
    }

    // Commit mode: insert every parsed row as a real asset + immutable v1 + findings
    const batchId = `IMP-${crypto.randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`;
    let nextSeq = await getNextAssetSequenceNumber(db, workspaceId);
    const { reviewerRows, openCountByReviewerId } = await loadReviewerWorkloads(
      db,
      workspaceId,
    );

    const createdAssets: Array<{
      id: string;
      assetCode: string;
      title: string;
      riskTier: RiskTier;
      riskScore: number;
    }> = [];

    await db.transaction(async (tx) => {
      for (const { item, rawCopy, matchedPartner, analysis } of analyzedRows) {
        const assetCode = formatAssetCode(nextSeq++);
        const assetId = assetCode;
        const versionId = `VER-${assetCode}-V1`;

        const initialStatus =
          analysis.riskTier === RiskTier.TIER_2_LEGAL
            ? AssetStatus.ESCALATED_LEGAL
            : AssetStatus.IN_REVIEW;

        const assignedReviewer = pickLeastLoadedFromPool(
          reviewerRows,
          openCountByReviewerId,
          analysis.riskTier,
        );
        if (assignedReviewer) {
          openCountByReviewerId.set(
            assignedReviewer.id,
            (openCountByReviewerId.get(assignedReviewer.id) ?? 0) + 1,
          );
        }

        const slaDueAt = computeSlaDueAt(
          {
            riskTier: analysis.riskTier,
            product: item.product,
            status: initialStatus,
          },
          now,
        ).toISOString();

        const expiresAt = addDaysIso(now, 90);
        const metadata: AssetMetadata = {
          ...item.metadata,
          submissionType: 'CSV_IMPORT',
          importBatchId: batchId,
        };

        await tx.insert(assets).values({
          workspaceId,
          id: assetId,
          assetCode,
          title: item.title,
          product: item.product,
          channel: item.channel,
          contentFormat: item.contentFormat,
          status: initialStatus,
          riskScore: analysis.riskScore,
          riskTier: analysis.riskTier,
          affiliatePartnerId: matchedPartner?.id ?? null,
          assignedTo: assignedReviewer?.id ?? null,
          currentVersionId: versionId,
          approvedVersionId: null,
          cleanPassBadge: analysis.cleanPassBadge,
          slaDueAt,
          slaPausedAt: null,
          expiresAt,
          submittedAt: nowIso,
          approvedAt: null,
          approvedBy: null,
          firstPassApproved: false,
          revisionCount: 0,
          qaAuditSample: analysis.qaAuditSample,
          metadataJson: JSON.stringify(metadata),
          createdAt: nowIso,
          updatedAt: nowIso,
        });

        await tx.insert(assetVersions).values({
          workspaceId,
          id: versionId,
          assetId,
          versionNumber: 1,
          rawContent: rawCopy,
          canonicalText: analysis.canonicalText,
          contentFormat: item.contentFormat,
          contentSha256: analysis.contentSha256,
          extractedClaimsJson: JSON.stringify(analysis.extractedClaims),
          engineMode: analysis.engineMode,
          riskScore: analysis.riskScore,
          riskTier: analysis.riskTier,
          rateCardSnapshotJson: analysis.rateCardUsed
            ? JSON.stringify(analysis.rateCardUsed)
            : null,
          deltaSummaryJson: null,
          securityTelemetryJson: JSON.stringify(analysis.securityTelemetry),
          submittedBy: item.submitter || actorName,
          createdAt: nowIso,
        });

        await insertDraftFindings(
          tx,
          workspaceId,
          assetId,
          versionId,
          analysis.findings,
          nowIso,
        );

        createdAssets.push({
          id: assetId,
          assetCode,
          title: item.title,
          riskTier: analysis.riskTier,
          riskScore: analysis.riskScore,
        });
      }

      await appendAuditEvent(tx, workspaceId, {
        eventType: AuditEventType.CSV_IMPORT_COMPLETED,
        actorName,
        actorRole,
        entityType: 'import_batch',
        entityId: batchId,
        assetId: createdAssets[0]?.id ?? null,
        summary: `Imported ${createdAssets.length} asset(s) from legacy CSV tracker (${batchId}) and pre-triaged into live risk tiers.`,
        payload: {
          batchId,
          importedCount: createdAssets.length,
          warningCount: parsedCsv.warningCount,
          assetCodes: createdAssets.map((a) => a.assetCode),
          tierBreakdown: {
            TIER_0_FAST_TRACK: createdAssets.filter(
              (a) => a.riskTier === RiskTier.TIER_0_FAST_TRACK,
            ).length,
            TIER_1_ANALYST: createdAssets.filter(
              (a) => a.riskTier === RiskTier.TIER_1_ANALYST,
            ).length,
            TIER_2_LEGAL: createdAssets.filter(
              (a) => a.riskTier === RiskTier.TIER_2_LEGAL,
            ).length,
          },
        },
        createdAt: nowIso,
      });
    });

    return applyCookie(
      NextResponse.json(
        {
          importedCount: createdAssets.length,
          createdAssets,
          batchId,
        },
        { status: 201 },
      ),
    );
  } catch (err) {
    console.error('[POST /api/assets/import-csv] unexpected error:', err);
    return jsonError(
      500,
      'Failed to process legacy CSV tracker import.',
      err instanceof Error ? err.message : undefined,
    );
  }
}
