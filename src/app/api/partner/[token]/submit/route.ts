import crypto from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { appendAuditEvent } from '@/lib/db/audit';
import { db } from '@/lib/db/client';
import {
  affiliatePartners,
  assets,
  assetVersions,
  comments,
  findings,
} from '@/lib/db/schema';
import { resolveWorkspaceForRequest } from '@/lib/db/workspace';
import {
  ActorRole,
  AssetStatus,
  AuditEventType,
  Channel,
  ContentFormat,
  FindingStatus,
  Product,
  RiskTier,
} from '@/lib/domain/enums';
import { computeSlaDueAt } from '@/lib/domain/state-machine';
import type { AssetMetadata } from '@/lib/domain/types';
import { runComplianceAnalysis } from '@/lib/engine/analyzer';
import { computeDeltaDiff } from '@/lib/engine/diff';
import { safeJsonParse } from '@/lib/utils';

export const runtime = 'nodejs';

const PartnerSubmitSchema = z.object({
  assetId: z.string().trim().min(1, 'assetId is required'),
  updatedCopy: z.string().trim().min(1, 'updatedCopy is required'),
  submittedByEmail: z.string().trim().optional(),
  note: z.string().trim().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  try {
    const { workspaceId, applyCookie } =
      await resolveWorkspaceForRequest(request);
    const { token } = await context.params;
    const trimmedToken = token.trim();

    const [partner] = await db
      .select()
      .from(affiliatePartners)
      .where(
        and(
          eq(affiliatePartners.workspaceId, workspaceId),
          eq(affiliatePartners.portalToken, trimmedToken),
        ),
      )
      .limit(1);

    if (!partner) {
      return applyCookie(
        NextResponse.json(
          { error: 'Invalid or expired partner compliance portal token.' },
          { status: 404 },
        ),
      );
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = PartnerSubmitSchema.safeParse(rawBody);
    if (!parsed.success) {
      return applyCookie(
        NextResponse.json(
          {
            error: 'Invalid submission payload.',
            details: parsed.error.flatten(),
          },
          { status: 400 },
        ),
      );
    }

    const { assetId, updatedCopy, submittedByEmail, note } = parsed.data;

    // Verify target asset exists in workspace AND strictly belongs to this partner!
    const [asset] = await db
      .select()
      .from(assets)
      .where(and(eq(assets.workspaceId, workspaceId), eq(assets.id, assetId)))
      .limit(1);

    if (!asset) {
      return applyCookie(
        NextResponse.json(
          { error: `Placement asset "${assetId}" not found.` },
          { status: 404 },
        ),
      );
    }

    if (asset.affiliatePartnerId !== partner.id) {
      return applyCookie(
        NextResponse.json(
          {
            error:
              'Forbidden: this scoped partner token cannot submit revisions for another placement.',
          },
          { status: 403 },
        ),
      );
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const isHtml =
      /<\/?(?:html|head|body|div|span|p|section|article|header|footer|table|tr|td|a|h[1-6]|style)\b/i.test(
        updatedCopy,
      );
    const contentFormat = isHtml ? ContentFormat.HTML : ContentFormat.PLAIN_TEXT;
    const metadata = safeJsonParse<AssetMetadata>(asset.metadataJson, {});

    const existingVersions = await db
      .select()
      .from(assetVersions)
      .where(
        and(
          eq(assetVersions.workspaceId, workspaceId),
          eq(assetVersions.assetId, asset.id),
        ),
      )
      .orderBy(desc(assetVersions.versionNumber));

    const prevVersion = existingVersions[0] ?? null;
    const newVersionNumber = (prevVersion?.versionNumber ?? 0) + 1;

    const analysis = await runComplianceAnalysis({
      mode: 'full',
      product: asset.product as Product,
      channel: asset.channel as Channel,
      contentFormat,
      rawContent: updatedCopy,
      metadata,
      channelFields: metadata.channelFields ?? null,
      affiliatePartner: partner,
      assetId: asset.id,
      expiresAt: asset.expiresAt,
      db,
      workspaceId,
      cookieInput: request,
      now,
    });

    const deltaDiff = prevVersion
      ? computeDeltaDiff(prevVersion.canonicalText, analysis.canonicalText, {
          fromVersionNumber: prevVersion.versionNumber,
          toVersionNumber: newVersionNumber,
        })
      : null;

    const nextStatus: AssetStatus =
      analysis.riskTier === RiskTier.TIER_2_LEGAL
        ? AssetStatus.ESCALATED_LEGAL
        : AssetStatus.IN_REVIEW;

    const slaDueAt = computeSlaDueAt(
      {
        riskTier: analysis.riskTier,
        product: asset.product as Product,
        status: nextStatus,
      },
      now,
    ).toISOString();

    const submitterLabel =
      submittedByEmail && submittedByEmail.length > 0
        ? `${partner.name} (${submittedByEmail})`
        : partner.name;

    const newVersionId = `ver_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;

    await db.transaction(async (tx) => {
      // 1. Insert strictly immutable v(n+1)
      await tx.insert(assetVersions).values({
        workspaceId,
        id: newVersionId,
        assetId: asset.id,
        versionNumber: newVersionNumber,
        rawContent: updatedCopy,
        canonicalText: analysis.canonicalText,
        contentFormat,
        contentSha256: analysis.contentSha256,
        extractedClaimsJson: JSON.stringify(analysis.extractedClaims),
        engineMode: analysis.engineMode,
        riskScore: analysis.riskScore,
        riskTier: analysis.riskTier,
        rateCardSnapshotJson: analysis.rateCardUsed
          ? JSON.stringify(analysis.rateCardUsed)
          : null,
        deltaSummaryJson: deltaDiff ? JSON.stringify(deltaDiff) : null,
        securityTelemetryJson: JSON.stringify(analysis.securityTelemetry),
        submittedBy: submitterLabel,
        createdAt: nowIso,
      });

      // 2. Insert deduplicated findings for v(n+1)
      for (const finding of analysis.findings) {
        const findingId = `fnd_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
        await tx
          .insert(findings)
          .values({
            workspaceId,
            id: findingId,
            assetId: asset.id,
            assetVersionId: newVersionId,
            ruleId: finding.ruleId,
            source: finding.source,
            severity: finding.severity,
            title: finding.title,
            explanation: finding.explanation,
            statutoryCitation: finding.statutoryCitation,
            exactQuote: finding.exactQuote ?? null,
            spanStart: finding.spanStart ?? null,
            spanEnd: finding.spanEnd ?? null,
            suggestedRewrite: finding.suggestedRewrite ?? null,
            recommendedDisclosureId: finding.recommendedDisclosureId ?? null,
            quarantinedPayload: finding.quarantinedPayload ?? null,
            status: FindingStatus.OPEN,
            dismissRationaleCode: null,
            dismissRationaleNote: null,
            dismissedBy: null,
            dismissedByRole: null,
            dismissedAt: null,
            createdAt: nowIso,
          })
          .onConflictDoNothing();
      }

      // 3. Update asset pointer, status, risk tier & revision count
      await tx
        .update(assets)
        .set({
          currentVersionId: newVersionId,
          contentFormat,
          status: nextStatus,
          riskScore: analysis.riskScore,
          riskTier: analysis.riskTier,
          cleanPassBadge: analysis.cleanPassBadge,
          slaDueAt,
          slaPausedAt: null,
          revisionCount: asset.revisionCount + 1,
          firstPassApproved: false,
          qaAuditSample: analysis.qaAuditSample,
          updatedAt: nowIso,
        })
        .where(
          and(eq(assets.workspaceId, workspaceId), eq(assets.id, asset.id)),
        );

      // 4. Optional partner remediation note as workbench comment
      if (note && note.length > 0) {
        await tx.insert(comments).values({
          workspaceId,
          id: `cmt_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`,
          assetId: asset.id,
          assetVersionId: newVersionId,
          authorName: submitterLabel,
          authorRole: ActorRole.AFFILIATE_OPS,
          body: `[Partner Portal Remediation Note] ${note}`,
          spanStart: null,
          spanEnd: null,
          quotedText: null,
          isResolved: false,
          resolvedBy: null,
          resolvedAt: null,
          createdAt: nowIso,
        });
      }

      // 5. Append immutable SHA-256 audit event
      await appendAuditEvent(tx, workspaceId, {
        eventType: AuditEventType.PARTNER_PORTAL_SUBMISSION,
        actorName: submitterLabel,
        actorRole: ActorRole.AFFILIATE_OPS,
        entityType: 'ASSET_VERSION',
        entityId: newVersionId,
        assetId: asset.id,
        summary: `${partner.name} submitted remediated ${asset.assetCode} v${newVersionNumber} via scoped Partner Portal (Risk ${analysis.riskScore}/100 · ${nextStatus})`,
        payload: {
          partnerId: partner.id,
          partnerName: partner.name,
          submittedByEmail: submittedByEmail ?? null,
          assetId: asset.id,
          assetCode: asset.assetCode,
          versionId: newVersionId,
          versionNumber: newVersionNumber,
          contentSha256: analysis.contentSha256,
          riskScore: analysis.riskScore,
          riskTier: analysis.riskTier,
          routedStatus: nextStatus,
          findingsCount: analysis.findings.length,
          note: note ?? null,
        },
        createdAt: nowIso,
      });
    });

    return applyCookie(
      NextResponse.json(
        {
          assetId: asset.id,
          assetCode: asset.assetCode,
          newVersionNumber,
          versionNumber: newVersionNumber,
          versionId: newVersionId,
          contentSha256: analysis.contentSha256,
          riskScore: analysis.riskScore,
          riskTier: analysis.riskTier,
          status: nextStatus,
          findingsCount: analysis.findings.length,
          submittedAt: nowIso,
        },
        { status: 201 },
      ),
    );
  } catch (err) {
    console.error('[POST /api/partner/[token]/submit] error:', err);
    return NextResponse.json(
      { error: 'Failed to submit partner placement update.' },
      { status: 500 },
    );
  }
}
