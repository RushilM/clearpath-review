import crypto from 'node:crypto';
import { and, asc, eq, inArray, or } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import {
  ActorRole,
  AssetStatus,
  Channel,
  ContentFormat,
  DriftStatus,
  DriftType,
  EngineMode,
  FindingSource,
  FindingStatus,
  PartnerCompModel,
  PartnerRiskRating,
  Product,
  RiskTier,
  SEVERITY_RANK,
  Severity,
  type DismissRationaleCode,
  type RuleDomain,
} from '@/lib/domain/enums';
import type {
  AffiliatePartnerDTO,
  AssetMetadata,
  AssetSummaryDTO,
  AssetVersionDTO,
  CommentDTO,
  DeltaDiffResult,
  DisclosureSnippetDTO,
  DriftEventDTO,
  ExtractedClaims,
  FindingDTO,
  RateCardEntryDTO,
  ReviewerDTO,
  SecurityTelemetry,
} from '@/lib/domain/types';
import type { DbOrTx } from '@/lib/db/client';
import {
  affiliatePartners,
  assetVersions,
  assets,
  driftEvents,
  findings,
  reviewers,
  type AffiliatePartnerRow,
  type AssetRow,
  type AssetVersionRow,
  type CommentRow,
  type DisclosureSnippetRow,
  type DriftEventRow,
  type FindingRow,
  type ReviewerRow,
  type RuleRow,
} from '@/lib/db/schema';
import type { DraftFinding } from '@/lib/engine/rate-card';
import { computePartnerHealthScore } from '@/lib/engine/scoring';
import { safeJsonParse } from '@/lib/utils';

// ============================================================================
// ClearPath Review — Shared Workflow API Helpers & DTO Mappers
// ============================================================================

export const OPEN_WORKLOAD_STATUSES: readonly AssetStatus[] = [
  AssetStatus.IN_REVIEW,
  AssetStatus.ESCALATED_LEGAL,
  AssetStatus.STALE_RATE_DRIFT,
];

const NON_BREACHABLE_STATUSES = new Set<string>([
  AssetStatus.APPROVED,
  AssetStatus.REJECTED,
  AssetStatus.EXPIRED,
  AssetStatus.EXPIRING_SOON,
  AssetStatus.DRAFT,
]);

const RISK_TIER_SORT_RANK: Record<string, number> = {
  [RiskTier.TIER_2_LEGAL]: 0,
  [RiskTier.TIER_1_ANALYST]: 1,
  [RiskTier.TIER_0_FAST_TRACK]: 2,
};

export const EMPTY_EXTRACTED_CLAIMS: ExtractedClaims = {
  aprs: [],
  interestRates: [],
  introApr: null,
  introMonths: null,
  originationFeeRange: null,
  annualFee: null,
  monthlyPayments: [],
  loanAmounts: [],
  termMonths: [],
  promoOfferClaims: [],
  hasNmlsNumber: false,
  hasEqualHousing: false,
  hasAprLabel: false,
  hasStopOptOut: false,
  hasPhysicalAddress: false,
  hasUnsubscribe: false,
};

export function jsonError(
  status: number,
  error: string,
  details?: unknown,
): NextResponse {
  return NextResponse.json(
    details !== undefined ? { error, details } : { error },
    { status },
  );
}

export async function parseJsonBody<T = unknown>(
  request: Request,
): Promise<{ ok: true; data: T } | { ok: false; response: NextResponse }> {
  try {
    const data = (await request.json()) as T;
    return { ok: true, data };
  } catch {
    return {
      ok: false,
      response: jsonError(400, 'Invalid JSON request body.'),
    };
  }
}

export function addDaysIso(fromDate: Date, days: number): string {
  return new Date(fromDate.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
}

export function mapFindingRowToDTO(
  row: FindingRow,
  ruleMap?: Map<string, RuleRow>,
): FindingDTO {
  const rule = ruleMap?.get(row.ruleId);
  return {
    id: row.id,
    assetId: row.assetId,
    assetVersionId: row.assetVersionId,
    ruleId: row.ruleId,
    ruleName: rule?.name,
    ruleDomain: rule ? (rule.domain as RuleDomain) : undefined,
    source: row.source as FindingSource,
    severity: row.severity as Severity,
    title: row.title,
    explanation: row.explanation,
    statutoryCitation: row.statutoryCitation,
    exactQuote: row.exactQuote,
    spanStart: row.spanStart,
    spanEnd: row.spanEnd,
    suggestedRewrite: row.suggestedRewrite,
    recommendedDisclosureId: row.recommendedDisclosureId,
    quarantinedPayload: row.quarantinedPayload,
    status: row.status as FindingStatus,
    dismissRationaleCode:
      (row.dismissRationaleCode as DismissRationaleCode | null) ?? null,
    dismissRationaleNote: row.dismissRationaleNote,
    dismissedBy: row.dismissedBy,
    dismissedByRole: (row.dismissedByRole as ActorRole | null) ?? null,
    dismissedAt: row.dismissedAt,
    createdAt: row.createdAt,
  };
}

export function mapCommentRowToDTO(row: CommentRow): CommentDTO {
  return {
    id: row.id,
    assetId: row.assetId,
    assetVersionId: row.assetVersionId,
    authorName: row.authorName,
    authorRole: row.authorRole as ActorRole,
    body: row.body,
    spanStart: row.spanStart,
    spanEnd: row.spanEnd,
    quotedText: row.quotedText,
    isResolved: Boolean(row.isResolved),
    resolvedBy: row.resolvedBy,
    resolvedAt: row.resolvedAt,
    createdAt: row.createdAt,
  };
}

export function mapDisclosureRowToDTO(
  row: DisclosureSnippetRow,
  usageCount?: number,
): DisclosureSnippetDTO {
  return {
    id: row.id,
    title: row.title,
    product: row.product as Product | 'ALL',
    channel: row.channel as Channel | 'ALL',
    statutoryBasis: row.statutoryBasis,
    body: row.body,
    requiredTokens: safeJsonParse<string[]>(row.requiredTokensJson, []),
    isLocked: Boolean(row.isLocked),
    version: row.version,
    usageCount,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function mapAffiliatePartnerRowToDTO(
  row: AffiliatePartnerRow,
  activePlacementsCount?: number,
): AffiliatePartnerDTO {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    domain: row.domain,
    partnerType: row.partnerType,
    compModel: row.compModel as PartnerCompModel,
    monitoredUrl: row.monitoredUrl,
    portalToken: row.portalToken,
    contactEmail: row.contactEmail,
    riskRating: row.riskRating as PartnerRiskRating,
    complianceScore: row.complianceScore,
    activeDriftCount: row.activeDriftCount,
    hasCloakingFlag: Boolean(row.hasCloakingFlag),
    lastScannedAt: row.lastScannedAt,
    activePlacementsCount,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function mapDriftEventRowToDTO(
  row: DriftEventRow,
  assetMap?: Map<string, AssetRow>,
  partnerMap?: Map<string, AffiliatePartnerRow>,
): DriftEventDTO {
  const asset = assetMap?.get(row.assetId);
  const partner = row.affiliatePartnerId
    ? partnerMap?.get(row.affiliatePartnerId)
    : undefined;
  return {
    id: row.id,
    assetId: row.assetId,
    assetCode: asset?.assetCode,
    assetTitle: asset?.title,
    affiliatePartnerId: row.affiliatePartnerId,
    affiliatePartnerName: partner?.name ?? null,
    driftType: row.driftType as DriftType,
    severity: row.severity as Severity,
    status: row.status as DriftStatus,
    summary: row.summary,
    baselineSnapshot: row.baselineSnapshot,
    observedSnapshot: row.observedSnapshot,
    diffDetails: safeJsonParse<Record<string, unknown>>(row.diffDetailsJson, {}),
    cloakingPayload: row.cloakingPayload,
    remediationNoticeBody: row.remediationNoticeBody,
    remediationSentAt: row.remediationSentAt,
    remediationSentBy: row.remediationSentBy,
    detectedAt: row.detectedAt,
    resolvedAt: row.resolvedAt,
  };
}

export function mapAssetVersionRowToDTO(row: AssetVersionRow): AssetVersionDTO {
  const parsedClaims = safeJsonParse<Partial<ExtractedClaims>>(
    row.extractedClaimsJson,
    {},
  );
  return {
    id: row.id,
    assetId: row.assetId,
    versionNumber: row.versionNumber,
    rawContent: row.rawContent,
    canonicalText: row.canonicalText,
    contentFormat: row.contentFormat as ContentFormat,
    contentSha256: row.contentSha256,
    extractedClaims: {
      ...EMPTY_EXTRACTED_CLAIMS,
      ...parsedClaims,
    },
    engineMode: row.engineMode as EngineMode,
    riskScore: row.riskScore,
    riskTier: row.riskTier as RiskTier,
    rateCardSnapshot: safeJsonParse<RateCardEntryDTO | null>(
      row.rateCardSnapshotJson,
      null,
    ),
    deltaSummary: safeJsonParse<DeltaDiffResult | null>(
      row.deltaSummaryJson,
      null,
    ),
    securityTelemetry: safeJsonParse<SecurityTelemetry | null>(
      row.securityTelemetryJson,
      null,
    ),
    submittedBy: row.submittedBy,
    createdAt: row.createdAt,
  };
}

export interface AssetSummaryBuildContext {
  partnersById: Map<string, AffiliatePartnerRow>;
  reviewersById: Map<string, ReviewerRow>;
  versionsById: Map<string, AssetVersionRow>;
  findingsByVersionId: Map<string, FindingRow[]>;
  nowMs: number;
}

export function buildAssetSummaryDTO(
  row: AssetRow,
  ctx: AssetSummaryBuildContext,
): AssetSummaryDTO {
  const currentVersion = row.currentVersionId
    ? ctx.versionsById.get(row.currentVersionId)
    : undefined;
  const versionFindings = row.currentVersionId
    ? (ctx.findingsByVersionId.get(row.currentVersionId) ?? [])
    : [];
  const openFindings = versionFindings.filter(
    (f) => f.status === FindingStatus.OPEN,
  );

  let criticalFindingsCount = 0;
  let highFindingsCount = 0;
  for (const f of openFindings) {
    if (f.severity === Severity.CRITICAL) criticalFindingsCount += 1;
    else if (f.severity === Severity.HIGH) highFindingsCount += 1;
  }

  const topFinding = [...openFindings].sort((a, b) => {
    const rankDiff =
      (SEVERITY_RANK[b.severity as Severity] ?? 0) -
      (SEVERITY_RANK[a.severity as Severity] ?? 0);
    if (rankDiff !== 0) return rankDiff;
    return a.ruleId.localeCompare(b.ruleId);
  })[0];

  const partner = row.affiliatePartnerId
    ? ctx.partnersById.get(row.affiliatePartnerId)
    : undefined;
  const reviewer = row.assignedTo
    ? ctx.reviewersById.get(row.assignedTo)
    : undefined;

  const currentVersionNumber = currentVersion?.versionNumber ?? 1;
  const slaBreached = Boolean(
    row.slaDueAt &&
      !row.slaPausedAt &&
      !NON_BREACHABLE_STATUSES.has(row.status) &&
      new Date(row.slaDueAt).getTime() < ctx.nowMs,
  );

  // Extract optional cleanPassBadge fallback from extractedClaimsJson if column is null
  let cleanPassBadge = row.cleanPassBadge ?? null;
  if (!cleanPassBadge && currentVersion?.extractedClaimsJson) {
    const parsedClaims = safeJsonParse<Record<string, unknown>>(
      currentVersion.extractedClaimsJson,
      {},
    );
    if (
      typeof parsedClaims.cleanPassBadge === 'string' &&
      parsedClaims.cleanPassBadge.trim().length > 0
    ) {
      cleanPassBadge = parsedClaims.cleanPassBadge;
    }
  }

  return {
    id: row.id,
    assetCode: row.assetCode,
    title: row.title,
    product: row.product as Product,
    channel: row.channel as Channel,
    contentFormat: row.contentFormat as ContentFormat,
    status: row.status as AssetStatus,
    riskScore: row.riskScore,
    riskTier: row.riskTier as RiskTier,
    affiliatePartnerId: row.affiliatePartnerId,
    affiliatePartnerName: partner?.name ?? null,
    assignedTo: row.assignedTo,
    assignedReviewerName: reviewer?.name ?? null,
    currentVersionId: row.currentVersionId,
    currentVersionNumber,
    approvedVersionId: row.approvedVersionId,
    openFindingsCount: openFindings.length,
    criticalFindingsCount,
    highFindingsCount,
    topRuleId: topFinding?.ruleId ?? null,
    topRuleTitle: topFinding?.title ?? null,
    cleanPassBadge,
    hasDeltaFromPrevious:
      currentVersionNumber > 1 || Boolean(currentVersion?.deltaSummaryJson),
    slaDueAt: row.slaDueAt,
    slaPausedAt: row.slaPausedAt,
    slaBreached,
    expiresAt: row.expiresAt,
    submittedAt: row.submittedAt,
    approvedAt: row.approvedAt,
    approvedBy: row.approvedBy,
    firstPassApproved: Boolean(row.firstPassApproved),
    revisionCount: row.revisionCount,
    qaAuditSample: Boolean(row.qaAuditSample),
    metadata: safeJsonParse<AssetMetadata>(row.metadataJson, {}),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function sortAssetSummaries(
  list: AssetSummaryDTO[],
): AssetSummaryDTO[] {
  return [...list].sort((a, b) => {
    const tierDiff =
      (RISK_TIER_SORT_RANK[a.riskTier] ?? 9) -
      (RISK_TIER_SORT_RANK[b.riskTier] ?? 9);
    if (tierDiff !== 0) return tierDiff;

    const aDrift = a.status === AssetStatus.STALE_RATE_DRIFT ? 0 : 1;
    const bDrift = b.status === AssetStatus.STALE_RATE_DRIFT ? 0 : 1;
    if (aDrift !== bDrift) return aDrift - bDrift;

    const aBreached = a.slaBreached ? 0 : 1;
    const bBreached = b.slaBreached ? 0 : 1;
    if (aBreached !== bBreached) return aBreached - bBreached;

    const aDue = a.slaDueAt
      ? new Date(a.slaDueAt).getTime()
      : Number.MAX_SAFE_INTEGER;
    const bDue = b.slaDueAt
      ? new Date(b.slaDueAt).getTime()
      : Number.MAX_SAFE_INTEGER;
    if (aDue !== bDue) return aDue - bDue;

    if (b.riskScore !== a.riskScore) return b.riskScore - a.riskScore;
    return b.submittedAt.localeCompare(a.submittedAt);
  });
}

export interface AssetListFilters {
  product?: string | null;
  channel?: string | null;
  status?: string | null;
  riskTier?: string | null;
  search?: string | null;
}

export async function loadWorkspaceAssetSummaries(
  dbOrTx: DbOrTx,
  workspaceId: string,
  filters?: AssetListFilters,
): Promise<AssetSummaryDTO[]> {
  const [assetRows, versionRows, findingRows, partnerRows, reviewerRows] =
    await Promise.all([
      dbOrTx
        .select()
        .from(assets)
        .where(eq(assets.workspaceId, workspaceId)),
      dbOrTx
        .select()
        .from(assetVersions)
        .where(eq(assetVersions.workspaceId, workspaceId)),
      dbOrTx
        .select()
        .from(findings)
        .where(eq(findings.workspaceId, workspaceId)),
      dbOrTx
        .select()
        .from(affiliatePartners)
        .where(eq(affiliatePartners.workspaceId, workspaceId)),
      dbOrTx
        .select()
        .from(reviewers)
        .where(eq(reviewers.workspaceId, workspaceId)),
    ]);

  const findingsByVersionId = new Map<string, FindingRow[]>();
  for (const f of findingRows) {
    const arr = findingsByVersionId.get(f.assetVersionId);
    if (arr) {
      arr.push(f);
    } else {
      findingsByVersionId.set(f.assetVersionId, [f]);
    }
  }

  const ctx: AssetSummaryBuildContext = {
    partnersById: new Map(partnerRows.map((p) => [p.id, p])),
    reviewersById: new Map(reviewerRows.map((r) => [r.id, r])),
    versionsById: new Map(versionRows.map((v) => [v.id, v])),
    findingsByVersionId,
    nowMs: Date.now(),
  };

  let summaries = assetRows.map((row) => buildAssetSummaryDTO(row, ctx));

  if (filters) {
    if (filters.product && filters.product !== 'ALL') {
      summaries = summaries.filter((a) => a.product === filters.product);
    }
    if (filters.channel && filters.channel !== 'ALL') {
      summaries = summaries.filter((a) => a.channel === filters.channel);
    }
    if (filters.status && filters.status !== 'ALL') {
      summaries = summaries.filter((a) => a.status === filters.status);
    }
    if (filters.riskTier && filters.riskTier !== 'ALL') {
      summaries = summaries.filter((a) => a.riskTier === filters.riskTier);
    }
    if (filters.search && filters.search.trim().length > 0) {
      const q = filters.search.trim().toLowerCase();
      summaries = summaries.filter((a) => {
        const hay = [
          a.id,
          a.assetCode,
          a.title,
          a.topRuleId ?? '',
          a.topRuleTitle ?? '',
          a.affiliatePartnerName ?? '',
          a.assignedReviewerName ?? '',
          a.cleanPassBadge ?? '',
        ]
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      });
    }
  }

  return sortAssetSummaries(summaries);
}

export async function loadAssetSummaryById(
  dbOrTx: DbOrTx,
  workspaceId: string,
  assetId: string,
): Promise<AssetSummaryDTO | null> {
  const [row] = await dbOrTx
    .select()
    .from(assets)
    .where(and(eq(assets.workspaceId, workspaceId), eq(assets.id, assetId)))
    .limit(1);

  if (!row) return null;

  const [versionRows, findingRows, partnerRows, reviewerRows] =
    await Promise.all([
      row.currentVersionId
        ? dbOrTx
            .select()
            .from(assetVersions)
            .where(
              and(
                eq(assetVersions.workspaceId, workspaceId),
                eq(assetVersions.id, row.currentVersionId),
              ),
            )
            .limit(1)
        : Promise.resolve([]),
      row.currentVersionId
        ? dbOrTx
            .select()
            .from(findings)
            .where(
              and(
                eq(findings.workspaceId, workspaceId),
                eq(findings.assetVersionId, row.currentVersionId),
              ),
            )
        : Promise.resolve([]),
      row.affiliatePartnerId
        ? dbOrTx
            .select()
            .from(affiliatePartners)
            .where(
              and(
                eq(affiliatePartners.workspaceId, workspaceId),
                eq(affiliatePartners.id, row.affiliatePartnerId),
              ),
            )
            .limit(1)
        : Promise.resolve([]),
      row.assignedTo
        ? dbOrTx
            .select()
            .from(reviewers)
            .where(
              and(
                eq(reviewers.workspaceId, workspaceId),
                eq(reviewers.id, row.assignedTo),
              ),
            )
            .limit(1)
        : Promise.resolve([]),
    ]);

  const findingsByVersionId = new Map<string, FindingRow[]>();
  if (row.currentVersionId) {
    findingsByVersionId.set(row.currentVersionId, findingRows);
  }

  return buildAssetSummaryDTO(row, {
    partnersById: new Map(partnerRows.map((p) => [p.id, p])),
    reviewersById: new Map(reviewerRows.map((r) => [r.id, r])),
    versionsById: new Map(versionRows.map((v) => [v.id, v])),
    findingsByVersionId,
    nowMs: Date.now(),
  });
}

export async function findAssetByIdOrCode(
  dbOrTx: DbOrTx,
  workspaceId: string,
  idOrCode: string,
): Promise<AssetRow | null> {
  const trimmed = idOrCode.trim();
  if (!trimmed) return null;
  const upper = trimmed.toUpperCase();

  const [match] = await dbOrTx
    .select()
    .from(assets)
    .where(
      and(
        eq(assets.workspaceId, workspaceId),
        or(
          eq(assets.id, trimmed),
          eq(assets.assetCode, trimmed),
          eq(assets.assetCode, upper),
          eq(assets.id, upper),
        ),
      ),
    )
    .limit(1);

  return match ?? null;
}

export async function getNextAssetSequenceNumber(
  dbOrTx: DbOrTx,
  workspaceId: string,
): Promise<number> {
  const existing = await dbOrTx
    .select({ assetCode: assets.assetCode })
    .from(assets)
    .where(eq(assets.workspaceId, workspaceId));

  let maxNum = 0;
  for (const row of existing) {
    const m = /^CP-\d{4}-(\d+)$/i.exec(row.assetCode);
    if (m) {
      const n = parseInt(m[1], 10);
      if (Number.isFinite(n) && n > maxNum) {
        maxNum = n;
      }
    }
  }
  return maxNum + 1;
}

export function formatAssetCode(seqNum: number, year = 2026): string {
  return `CP-${year}-${String(seqNum).padStart(3, '0')}`;
}

export async function loadReviewerWorkloads(
  dbOrTx: DbOrTx,
  workspaceId: string,
): Promise<{
  reviewerRows: ReviewerRow[];
  openCountByReviewerId: Map<string, number>;
}> {
  const [reviewerRows, openAssetRows] = await Promise.all([
    dbOrTx
      .select()
      .from(reviewers)
      .where(eq(reviewers.workspaceId, workspaceId))
      .orderBy(asc(reviewers.createdAt), asc(reviewers.id)),
    dbOrTx
      .select({
        id: assets.id,
        assignedTo: assets.assignedTo,
      })
      .from(assets)
      .where(
        and(
          eq(assets.workspaceId, workspaceId),
          inArray(assets.status, [...OPEN_WORKLOAD_STATUSES]),
        ),
      ),
  ]);

  const openCountByReviewerId = new Map<string, number>();
  for (const r of reviewerRows) {
    openCountByReviewerId.set(r.id, 0);
  }
  for (const a of openAssetRows) {
    if (a.assignedTo) {
      openCountByReviewerId.set(
        a.assignedTo,
        (openCountByReviewerId.get(a.assignedTo) ?? 0) + 1,
      );
    }
  }

  return { reviewerRows, openCountByReviewerId };
}

export function toReviewerDTO(
  row: ReviewerRow,
  activeAssignedCount: number,
): ReviewerDTO {
  const utilizationPct =
    row.maxCapacity > 0
      ? Math.round((activeAssignedCount / row.maxCapacity) * 100)
      : 0;

  return {
    id: row.id,
    name: row.name,
    title: row.title,
    role: row.role as ActorRole,
    email: row.email,
    isOoo: Boolean(row.isOoo),
    maxCapacity: row.maxCapacity,
    activeAssignedCount,
    utilizationPct,
    updatedAt: row.updatedAt,
  };
}

export async function loadWorkspaceReviewers(
  dbOrTx: DbOrTx,
  workspaceId: string,
): Promise<ReviewerDTO[]> {
  const { reviewerRows, openCountByReviewerId } = await loadReviewerWorkloads(
    dbOrTx,
    workspaceId,
  );

  // Consistent ordering: Compliance Analysts first, Legal Approvers next
  const roleOrder: Record<string, number> = {
    [ActorRole.COMPLIANCE_REVIEWER]: 0,
    [ActorRole.LEGAL_APPROVER]: 1,
  };

  return [...reviewerRows]
    .sort((a, b) => {
      const rDiff = (roleOrder[a.role] ?? 5) - (roleOrder[b.role] ?? 5);
      if (rDiff !== 0) return rDiff;
      return a.name.localeCompare(b.name);
    })
    .map((r) => toReviewerDTO(r, openCountByReviewerId.get(r.id) ?? 0));
}

export function pickLeastLoadedFromPool(
  reviewerRows: readonly ReviewerRow[],
  openCountByReviewerId: Map<string, number>,
  riskTier: RiskTier,
): ReviewerRow | null {
  if (reviewerRows.length === 0) return null;

  const preferredRole =
    riskTier === RiskTier.TIER_2_LEGAL
      ? ActorRole.LEGAL_APPROVER
      : ActorRole.COMPLIANCE_REVIEWER;

  const available = reviewerRows.filter((r) => !r.isOoo);
  const preferredAvailable = available.filter((r) => r.role === preferredRole);
  const pool =
    preferredAvailable.length > 0
      ? preferredAvailable
      : available.length > 0
        ? available
        : reviewerRows.filter((r) => r.role === preferredRole).length > 0
          ? reviewerRows.filter((r) => r.role === preferredRole)
          : [...reviewerRows];

  return [...pool].sort((a, b) => {
    const loadA = openCountByReviewerId.get(a.id) ?? 0;
    const loadB = openCountByReviewerId.get(b.id) ?? 0;
    if (loadA !== loadB) return loadA - loadB;
    const utilA = a.maxCapacity > 0 ? loadA / a.maxCapacity : loadA;
    const utilB = b.maxCapacity > 0 ? loadB / b.maxCapacity : loadB;
    if (utilA !== utilB) return utilA - utilB;
    return a.id.localeCompare(b.id);
  })[0] ?? null;
}

export async function pickLeastLoadedReviewer(
  dbOrTx: DbOrTx,
  workspaceId: string,
  riskTier: RiskTier,
): Promise<ReviewerRow | null> {
  const { reviewerRows, openCountByReviewerId } = await loadReviewerWorkloads(
    dbOrTx,
    workspaceId,
  );
  return pickLeastLoadedFromPool(reviewerRows, openCountByReviewerId, riskTier);
}

export async function insertDraftFindings(
  dbOrTx: DbOrTx,
  workspaceId: string,
  assetId: string,
  versionId: string,
  draftFindings: readonly DraftFinding[],
  createdAt: string,
): Promise<FindingRow[]> {
  if (draftFindings.length === 0) return [];

  // Deduplicate defensively by ruleId (schema has UNIQUE(workspace_id, asset_version_id, rule_id))
  const seen = new Set<string>();
  const rows: FindingRow[] = [];

  for (const f of draftFindings) {
    if (seen.has(f.ruleId)) continue;
    seen.add(f.ruleId);
    rows.push({
      workspaceId,
      id: `FND-${versionId}-${f.ruleId}`,
      assetId,
      assetVersionId: versionId,
      ruleId: f.ruleId,
      source: f.source,
      severity: f.severity,
      title: f.title,
      explanation: f.explanation,
      statutoryCitation: f.statutoryCitation,
      exactQuote: f.exactQuote ?? null,
      spanStart: f.spanStart ?? null,
      spanEnd: f.spanEnd ?? null,
      suggestedRewrite: f.suggestedRewrite ?? null,
      recommendedDisclosureId: f.recommendedDisclosureId ?? null,
      quarantinedPayload: f.quarantinedPayload ?? null,
      status: f.status ?? FindingStatus.OPEN,
      dismissRationaleCode: f.dismissRationaleCode ?? null,
      dismissRationaleNote: f.dismissRationaleNote ?? null,
      dismissedBy: f.dismissedBy ?? null,
      dismissedByRole: f.dismissedByRole ?? null,
      dismissedAt: f.dismissedAt ?? null,
      createdAt,
    });
  }

  if (rows.length > 0) {
    await dbOrTx.insert(findings).values(rows);
  }
  return rows;
}

export function matchAffiliatePartner(
  partners: readonly AffiliatePartnerRow[],
  hints: {
    partnerName?: string | null;
    slugHint?: string | null;
    emailOrDomain?: string | null;
  },
): AffiliatePartnerRow | null {
  if (partners.length === 0) return null;

  if (hints.slugHint) {
    const slugLower = hints.slugHint.trim().toLowerCase();
    const bySlug = partners.find((p) => p.slug.toLowerCase() === slugLower);
    if (bySlug) return bySlug;
  }

  if (hints.partnerName) {
    const nameLower = hints.partnerName.trim().toLowerCase();
    const exact = partners.find((p) => p.name.toLowerCase() === nameLower);
    if (exact) return exact;
    const partial = partners.find(
      (p) =>
        p.name.toLowerCase().includes(nameLower) ||
        nameLower.includes(p.name.toLowerCase()) ||
        nameLower.includes(p.slug.toLowerCase().replace(/-/g, ' ')),
    );
    if (partial) return partial;
  }

  if (hints.emailOrDomain) {
    const textLower = hints.emailOrDomain.toLowerCase();
    const byDomain = partners.find((p) => {
      const domainRoot = p.domain.toLowerCase().split('.')[0];
      return (
        textLower.includes(p.domain.toLowerCase()) ||
        (domainRoot.length >= 4 && textLower.includes(domainRoot))
      );
    });
    if (byDomain) return byDomain;
  }

  return null;
}

export async function recomputeAffiliatePartnerHealth(
  dbOrTx: DbOrTx,
  workspaceId: string,
  partnerId: string,
  now: Date = new Date(),
): Promise<AffiliatePartnerRow | null> {
  const [partner] = await dbOrTx
    .select()
    .from(affiliatePartners)
    .where(
      and(
        eq(affiliatePartners.workspaceId, workspaceId),
        eq(affiliatePartners.id, partnerId),
      ),
    )
    .limit(1);

  if (!partner) return null;

  const [partnerDrifts, partnerAssets] = await Promise.all([
    dbOrTx
      .select()
      .from(driftEvents)
      .where(
        and(
          eq(driftEvents.workspaceId, workspaceId),
          eq(driftEvents.affiliatePartnerId, partnerId),
        ),
      ),
    dbOrTx
      .select()
      .from(assets)
      .where(
        and(
          eq(assets.workspaceId, workspaceId),
          eq(assets.affiliatePartnerId, partnerId),
        ),
      ),
  ]);

  const activeDrifts = partnerDrifts.filter(
    (d) =>
      d.status === DriftStatus.OPEN ||
      d.status === DriftStatus.REMEDIATION_SENT,
  );

  const currentVersionIds = partnerAssets
    .map((a) => a.currentVersionId)
    .filter((id): id is string => Boolean(id));

  const cutoffMs = now.getTime() - 30 * 24 * 60 * 60 * 1000;
  const openFindings =
    currentVersionIds.length > 0
      ? await dbOrTx
          .select()
          .from(findings)
          .where(
            and(
              eq(findings.workspaceId, workspaceId),
              inArray(findings.assetVersionId, currentVersionIds),
              eq(findings.status, FindingStatus.OPEN),
            ),
          )
      : [];

  let crit30d = 0;
  let high30d = 0;
  let hasCloakingFinding = false;

  for (const f of openFindings) {
    const createdMs = new Date(f.createdAt).getTime();
    if (!Number.isNaN(createdMs) && createdMs < cutoffMs) continue;
    if (f.severity === Severity.CRITICAL) crit30d += 1;
    else if (f.severity === Severity.HIGH) high30d += 1;
    if (f.ruleId === 'SEC-CLOAK-01') hasCloakingFinding = true;
  }

  const hasCloakingDrift = activeDrifts.some(
    (d) => d.driftType === DriftType.CLOAKED_MARKUP,
  );
  const hasCloaking = hasCloakingFinding || hasCloakingDrift;

  const { complianceScore, riskRating } = computePartnerHealthScore({
    openDriftCount: activeDrifts.length,
    crit30d,
    high30d,
    hasCloaking,
  });

  const updatedAt = now.toISOString();
  await dbOrTx
    .update(affiliatePartners)
    .set({
      complianceScore,
      riskRating,
      activeDriftCount: activeDrifts.length,
      hasCloakingFlag: hasCloaking,
      updatedAt,
    })
    .where(
      and(
        eq(affiliatePartners.workspaceId, workspaceId),
        eq(affiliatePartners.id, partnerId),
      ),
    );

  return {
    ...partner,
    complianceScore,
    riskRating,
    activeDriftCount: activeDrifts.length,
    hasCloakingFlag: hasCloaking,
    updatedAt,
  };
}

export function generateShortId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
}
