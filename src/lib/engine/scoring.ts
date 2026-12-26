import { eq } from 'drizzle-orm';
import {
  AssetStatus,
  CHANNEL_LABELS,
  Channel,
  EngineMode,
  FindingStatus,
  PartnerRiskRating,
  Product,
  RiskTier,
  Severity,
} from '@/lib/domain/enums';
import { getSlaTargetHours } from '@/lib/domain/state-machine';
import type { AnalyticsDTO } from '@/lib/domain/types';
import type { DbOrTx } from '@/lib/db/client';
import {
  affiliatePartners,
  assets,
  driftEvents,
  findings,
  rules,
} from '@/lib/db/schema';
import { isTier0QaSample } from '@/lib/security/crypto';

// ============================================================================
// ClearPath Review — Deterministic Risk Scoring, Routing, Partner Health & KPIs
// ============================================================================

export interface ScorableFinding {
  ruleId: string;
  severity: Severity;
  status?: FindingStatus | string;
}

export interface ComputeRiskAndRoutingInput {
  findings: readonly ScorableFinding[];
  channel: Channel;
  product: Product;
  affiliateRiskRating?: PartnerRiskRating | 'SUSPENDED' | null;
  hasCriticalOverride?: boolean;
  expiresAt?: string | Date | null;
  engineMode?: EngineMode;
  autoApproveBlocked?: boolean;
  assetId?: string;
  now?: Date;
}

export interface RiskAndRoutingResult {
  riskScore: number;
  riskTier: RiskTier;
  slaTargetHours: number;
  qaAuditSample: boolean;
  counts: {
    critical: number;
    high: number;
    medium: number;
    advisory: number;
    totalOpen: number;
  };
  affiliateModifier: number;
  appliedFloor: number;
}

function isFindingOpen(status?: string): boolean {
  if (!status) return true;
  return status === FindingStatus.OPEN || status === 'CARRIED_OVER';
}

/**
 * Deterministic 0–100 Risk Score and Tier 0 / Tier 1 / Tier 2 routing engine.
 * Formula:
 *   raw = 35*N_crit + 20*N_high + 10*N_med + 3*N_adv + affiliate_mod
 *   risk_score = min(100, max(floor, raw))
 *   affiliate_mod = 10 iff AFFILIATE_PAGE and >= 1 open finding
 *   floor = 95 (SEC-CLOAK-01 open), 75 (RATE-DRIFT-01 open), else 0
 */
export function computeRiskAndRouting(
  input: ComputeRiskAndRoutingInput,
): RiskAndRoutingResult {
  const now = input.now ?? new Date();
  const openFindings = input.findings.filter((f) => isFindingOpen(f.status));

  let critical = 0;
  let high = 0;
  let medium = 0;
  let advisory = 0;
  let hasOpenSecCloak = false;
  let hasOpenRateDrift = false;

  for (const finding of openFindings) {
    switch (finding.severity) {
      case Severity.CRITICAL:
        critical += 1;
        break;
      case Severity.HIGH:
        high += 1;
        break;
      case Severity.MEDIUM:
        medium += 1;
        break;
      case Severity.ADVISORY:
        advisory += 1;
        break;
    }
    if (finding.ruleId === 'SEC-CLOAK-01') {
      hasOpenSecCloak = true;
    }
    if (finding.ruleId === 'RATE-DRIFT-01') {
      hasOpenRateDrift = true;
    }
  }

  const totalOpen = critical + high + medium + advisory;
  const affiliateModifier =
    input.channel === Channel.AFFILIATE_PAGE && totalOpen > 0 ? 10 : 0;

  let appliedFloor = 0;
  if (hasOpenSecCloak) {
    appliedFloor = 95;
  } else if (hasOpenRateDrift) {
    appliedFloor = 75;
  }

  const rawScore =
    35 * critical + 20 * high + 10 * medium + 3 * advisory + affiliateModifier;
  const riskScore = Math.min(100, Math.max(appliedFloor, rawScore));

  const isExpired = (() => {
    if (!input.expiresAt) return false;
    const exp =
      input.expiresAt instanceof Date
        ? input.expiresAt
        : new Date(input.expiresAt);
    if (Number.isNaN(exp.getTime())) return false;
    return exp.getTime() <= now.getTime();
  })();

  const isHighRiskAffiliate =
    input.channel === Channel.AFFILIATE_PAGE &&
    (input.affiliateRiskRating === PartnerRiskRating.HIGH ||
      input.affiliateRiskRating === PartnerRiskRating.CRITICAL ||
      input.affiliateRiskRating === 'SUSPENDED');

  let riskTier: RiskTier;

  // Strict Precedence: TIER_2_LEGAL -> TIER_0_FAST_TRACK -> TIER_1_ANALYST
  if (
    critical >= 1 ||
    riskScore >= 60 ||
    input.hasCriticalOverride === true ||
    (isHighRiskAffiliate && high >= 1)
  ) {
    riskTier = RiskTier.TIER_2_LEGAL;
  } else if (
    critical === 0 &&
    high === 0 &&
    medium === 0 &&
    advisory <= 1 &&
    riskScore <= 3 &&
    input.channel !== Channel.AFFILIATE_PAGE &&
    input.product !== Product.MORTGAGE_PREQUAL &&
    !hasOpenRateDrift &&
    !hasOpenSecCloak &&
    !input.autoApproveBlocked &&
    input.engineMode !== EngineMode.DETERMINISTIC_FALLBACK &&
    !isExpired
  ) {
    riskTier = RiskTier.TIER_0_FAST_TRACK;
  } else {
    riskTier = RiskTier.TIER_1_ANALYST;
  }

  const slaTargetHours = getSlaTargetHours({
    riskTier,
    product: input.product,
    status: hasOpenRateDrift ? AssetStatus.STALE_RATE_DRIFT : undefined,
  });

  const qaAuditSample =
    riskTier === RiskTier.TIER_0_FAST_TRACK && input.assetId
      ? isTier0QaSample(input.assetId, 5)
      : false;

  return {
    riskScore,
    riskTier,
    slaTargetHours,
    qaAuditSample,
    counts: {
      critical,
      high,
      medium,
      advisory,
      totalOpen,
    },
    affiliateModifier,
    appliedFloor,
  };
}

// ----------------------------------------------------------------------------
// Affiliate Partner Compliance Health Score (0–100)
// ----------------------------------------------------------------------------

export interface PartnerHealthInput {
  openDriftCount: number;
  crit30d: number;
  high30d: number;
  hasCloaking: boolean;
}

export interface PartnerHealthResult {
  complianceScore: number;
  riskRating: PartnerRiskRating;
}

export function computePartnerHealthScore(
  input: PartnerHealthInput,
): PartnerHealthResult {
  const score = Math.max(
    0,
    Math.min(
      100,
      100 -
        25 * Math.max(0, input.openDriftCount) -
        15 * Math.max(0, input.crit30d) -
        8 * Math.max(0, input.high30d) -
        (input.hasCloaking ? 30 : 0),
    ),
  );

  let riskRating: PartnerRiskRating;
  if (score >= 85) {
    riskRating = PartnerRiskRating.LOW;
  } else if (score >= 60) {
    riskRating = PartnerRiskRating.MEDIUM;
  } else if (score >= 30) {
    riskRating = PartnerRiskRating.HIGH;
  } else {
    riskRating = PartnerRiskRating.CRITICAL;
  }

  return {
    complianceScore: score,
    riskRating,
  };
}

// ----------------------------------------------------------------------------
// Live Throughput Analytics Scorecard (100% DB-Computed)
// ----------------------------------------------------------------------------

function computeMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid];
  }
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

function roundTo(val: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(val * factor) / factor;
}

const LEGACY_MEDIAN_TAT_HOURS = 72.0;
const LEGACY_AVG_REVISION_ROUNDS = 3.4;

const ACTIVE_QUEUE_STATUSES = new Set<string>([
  AssetStatus.IN_REVIEW,
  AssetStatus.ESCALATED_LEGAL,
  AssetStatus.CHANGES_REQUESTED,
  AssetStatus.STALE_RATE_DRIFT,
]);

const RESOLVED_STATUSES = new Set<string>([
  AssetStatus.APPROVED,
  AssetStatus.EXPIRING_SOON,
  AssetStatus.EXPIRED,
  AssetStatus.REJECTED,
]);

export async function computeLiveAnalytics(
  db: DbOrTx,
  workspaceId: string,
  now: Date = new Date(),
): Promise<AnalyticsDTO> {
  const [assetRows, findingRows, ruleRows, partnerRows, driftRows] =
    await Promise.all([
      db
        .select()
        .from(assets)
        .where(eq(assets.workspaceId, workspaceId)),
      db
        .select()
        .from(findings)
        .where(eq(findings.workspaceId, workspaceId)),
      db
        .select()
        .from(rules)
        .where(eq(rules.workspaceId, workspaceId)),
      db
        .select()
        .from(affiliatePartners)
        .where(eq(affiliatePartners.workspaceId, workspaceId)),
      db
        .select()
        .from(driftEvents)
        .where(eq(driftEvents.workspaceId, workspaceId)),
    ]);

  const nowMs = now.getTime();
  const nonDraftAssets = assetRows.filter(
    (a) => a.status !== AssetStatus.DRAFT,
  );

  // 1. Median TAT (hours) across all approved assets
  const tatHoursList: number[] = [];
  for (const asset of assetRows) {
    if (!asset.approvedAt || !asset.submittedAt) continue;
    const submittedMs = new Date(asset.submittedAt).getTime();
    const approvedMs = new Date(asset.approvedAt).getTime();
    if (
      !Number.isNaN(submittedMs) &&
      !Number.isNaN(approvedMs) &&
      approvedMs >= submittedMs
    ) {
      tatHoursList.push((approvedMs - submittedMs) / 3_600_000);
    }
  }
  const medianTatHours = roundTo(computeMedian(tatHoursList), 1);
  const tatImprovementPct =
    tatHoursList.length > 0
      ? roundTo(
          Math.max(
            0,
            ((LEGACY_MEDIAN_TAT_HOURS - medianTatHours) /
              LEGACY_MEDIAN_TAT_HOURS) *
              100,
          ),
          1,
        )
      : 0;

  // 2. SLA Attainment %
  let slaMetCount = 0;
  for (const asset of nonDraftAssets) {
    if (!asset.slaDueAt) {
      slaMetCount += 1;
      continue;
    }
    const dueMs = new Date(asset.slaDueAt).getTime();
    if (Number.isNaN(dueMs)) {
      slaMetCount += 1;
      continue;
    }

    if (RESOLVED_STATUSES.has(asset.status)) {
      const resolvedIso = asset.approvedAt ?? asset.updatedAt;
      const resolvedMs = new Date(resolvedIso).getTime();
      if (Number.isNaN(resolvedMs) || resolvedMs <= dueMs) {
        slaMetCount += 1;
      }
    } else if (asset.slaPausedAt) {
      slaMetCount += 1;
    } else if (nowMs <= dueMs) {
      slaMetCount += 1;
    }
  }
  const slaAttainmentPct =
    nonDraftAssets.length > 0
      ? roundTo((100 * slaMetCount) / nonDraftAssets.length, 1)
      : 100;

  // 3. First-Pass Approval % & Avg Revision Rounds
  const completedOrRevised = assetRows.filter(
    (a) => a.approvedAt !== null || a.revisionCount >= 1,
  );
  const firstPassCount = completedOrRevised.filter(
    (a) => a.firstPassApproved,
  ).length;
  const totalRevisions = completedOrRevised.reduce(
    (sum, a) => sum + (a.revisionCount ?? 0),
    0,
  );
  const firstPassApprovalPct =
    completedOrRevised.length > 0
      ? roundTo((100 * firstPassCount) / completedOrRevised.length, 1)
      : 0;
  const avgRevisionRounds =
    completedOrRevised.length > 0
      ? roundTo(totalRevisions / completedOrRevised.length, 2)
      : 0;

  // 4. Tier-0 Fast-Track %
  const tier0Count = nonDraftAssets.filter(
    (a) => a.riskTier === RiskTier.TIER_0_FAST_TRACK,
  ).length;
  const tier0FastTrackPct =
    nonDraftAssets.length > 0
      ? roundTo((100 * tier0Count) / nonDraftAssets.length, 1)
      : 0;

  // 5. Queue & Drift Counters
  const activeQueueCount = assetRows.filter((a) =>
    ACTIVE_QUEUE_STATUSES.has(a.status),
  ).length;
  const approvedCount = assetRows.filter(
    (a) =>
      a.status === AssetStatus.APPROVED ||
      a.status === AssetStatus.EXPIRING_SOON,
  ).length;
  const staleDriftCount = assetRows.filter(
    (a) => a.status === AssetStatus.STALE_RATE_DRIFT,
  ).length;
  const openDriftAlertsCount = driftRows.filter(
    (d) => d.status === 'OPEN' || d.status === 'REMEDIATION_SENT',
  ).length;
  const expiringSoonCount = assetRows.filter(
    (a) => a.status === AssetStatus.EXPIRING_SOON,
  ).length;

  // 6. Violation Hotspots by Rule & Product
  const rulesById = new Map(ruleRows.map((r) => [r.id, r]));
  const assetsById = new Map(assetRows.map((a) => [a.id, a]));
  const hotspotMap = new Map<
    string,
    {
      ruleId: string;
      ruleName: string;
      product: Product | 'ALL';
      severity: Severity;
      count: number;
    }
  >();

  for (const f of findingRows) {
    const asset = assetsById.get(f.assetId);
    const productKey: Product | 'ALL' =
      (asset?.product as Product | undefined) ?? 'ALL';
    const mapKey = `${f.ruleId}::${productKey}`;
    const existing = hotspotMap.get(mapKey);
    if (existing) {
      existing.count += 1;
    } else {
      const ruleMeta = rulesById.get(f.ruleId);
      hotspotMap.set(mapKey, {
        ruleId: f.ruleId,
        ruleName: ruleMeta?.name ?? f.title,
        product: productKey,
        severity: f.severity as Severity,
        count: 1,
      });
    }
  }

  const violationHotspots = Array.from(hotspotMap.values())
    .sort((a, b) => b.count - a.count || a.ruleId.localeCompare(b.ruleId))
    .slice(0, 10);

  // 7. Velocity by Channel
  const channelOrder: Channel[] = [
    Channel.OWNED_WEB,
    Channel.PAID_SEARCH,
    Channel.PAID_SOCIAL,
    Channel.EMAIL,
    Channel.SMS,
    Channel.AFFILIATE_PAGE,
  ];
  const velocityByChannel = channelOrder
    .map((channel) => {
      const chAssets = assetRows.filter((a) => a.channel === channel);
      const chApproved = chAssets.filter(
        (a): a is typeof a & { approvedAt: string } => a.approvedAt !== null,
      );
      const chTats = chApproved
        .map((a) => {
          const s = new Date(a.submittedAt).getTime();
          const e = new Date(a.approvedAt).getTime();
          return !Number.isNaN(s) && !Number.isNaN(e) && e >= s
            ? (e - s) / 3_600_000
            : null;
        })
        .filter((v): v is number => v !== null);
      const chCompleted = chAssets.filter(
        (a) => a.approvedAt !== null || a.revisionCount >= 1,
      );
      const chFirstPass = chCompleted.filter((a) => a.firstPassApproved).length;

      return {
        channel,
        label: CHANNEL_LABELS[channel],
        totalAssets: chAssets.length,
        approvedAssets: chApproved.length,
        medianTatHours: roundTo(computeMedian(chTats), 1),
        firstPassPct:
          chCompleted.length > 0
            ? roundTo((100 * chFirstPass) / chCompleted.length, 1)
            : 0,
      };
    })
    .filter((entry) => entry.totalAssets > 0);

  // 8. Velocity / Health by Affiliate Partner
  const velocityByPartner = partnerRows
    .map((partner) => {
      const partnerAssets = assetRows.filter(
        (a) => a.affiliatePartnerId === partner.id,
      );
      const openPartnerDrifts = driftRows.filter(
        (d) =>
          d.affiliatePartnerId === partner.id &&
          (d.status === 'OPEN' || d.status === 'REMEDIATION_SENT'),
      ).length;

      return {
        partnerId: partner.id,
        partnerName: partner.name,
        complianceScore: partner.complianceScore,
        activePlacements: partnerAssets.length,
        openDrifts: openPartnerDrifts,
        riskRating: partner.riskRating as PartnerRiskRating,
      };
    })
    .sort((a, b) => a.complianceScore - b.complianceScore);

  return {
    legacyBaseline: {
      medianTatHours: LEGACY_MEDIAN_TAT_HOURS,
      avgRevisionRounds: LEGACY_AVG_REVISION_ROUNDS,
      label: 'Legacy Excel & Email (72h TAT · 3.40 rev)',
    },
    kpis: {
      medianTatHours,
      tatImprovementPct,
      slaAttainmentPct,
      firstPassApprovalPct,
      avgRevisionRounds,
      tier0FastTrackPct,
      activeQueueCount,
      approvedCount,
      staleDriftCount,
      openDriftAlertsCount,
      expiringSoonCount,
    },
    violationHotspots,
    velocityByChannel,
    velocityByPartner,
    computedAt: now.toISOString(),
  };
}
