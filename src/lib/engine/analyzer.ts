import { and, eq } from 'drizzle-orm';
import {
  ContentFormat,
  EngineMode,
  FindingSource,
  PartnerRiskRating,
  SEVERITY_RANK,
  type Channel,
  type DetectionType,
  type Product,
  type RuleDomain,
  type Severity,
} from '@/lib/domain/enums';
import type {
  AffiliatePartnerDTO,
  AnalyzeResultDTO,
  AssetMetadata,
  ChannelFields,
  RateCardEntryDTO,
  RuleDTO,
  SecurityTelemetry,
} from '@/lib/domain/types';
import type { DbOrTx } from '@/lib/db/client';
import {
  affiliatePartners,
  rateCardEntries,
  rules,
  type AffiliatePartnerRow,
  type NewRateCardEntryRow,
  type RateCardEntryRow,
  type RuleRow,
} from '@/lib/db/schema';
import {
  consumeServerDemoQuota,
  getEffectiveLlmCredentials,
  type CookieInput,
  type EffectiveLlmCredentials,
} from '@/lib/oauth/openrouter';
import { sha256Hex } from '@/lib/security/crypto';
import { sanitizeAndExtractHtml } from '@/lib/security/html-sanitizer';
import { safeJsonParse } from '@/lib/utils';
import {
  runQuarantinedSemanticAudit,
  verifyLlmFindings,
  type VerifiedLlmFinding,
} from './llm';
import { mapRateCardRowToDTO, type DraftFinding } from './rate-card';
import {
  runDeterministicRules,
  SYSTEM_RULES_METADATA,
  type SystemRuleMetadata,
} from './rules';
import { computeRiskAndRouting } from './scoring';

// ============================================================================
// ClearPath Review — Unified 5-Stage Compliance Analysis Pipeline
// Stage 1: Dual-Channel HTML/Unicode Sanitizer
// Stage 2: Deterministic 20-Rule Hard-Stop Engine + Live Rate-Card Diff (<50ms)
// Stage 3: Randomized 64-bit Nonce Spotlighted, Tool-Less LLM Semantic Audit
// Stage 4: Closed Rule Allowlist + Verbatim/Fuzzy Quote Grounding Gate
// Stage 5: Deterministic Dominance Merger + Deterministic Risk/Tier Scoring
// ============================================================================

export type RateCardAnalysisInput =
  | RateCardEntryDTO
  | RateCardEntryRow
  | (Omit<NewRateCardEntryRow, 'workspaceId'> & { workspaceId?: string });

export interface RunComplianceAnalysisInput {
  mode?: 'preflight' | 'full';
  product: Product;
  channel: Channel;
  contentFormat?: ContentFormat;
  rawContent: string;
  metadata?: AssetMetadata | Record<string, unknown> | null;
  channelFields?: ChannelFields | null;
  assetId?: string;
  expiresAt?: string | Date | null;
  hasCriticalOverride?: boolean;
  /** Pre-loaded rate card (if omitted and db+workspaceId supplied, loaded from DB) */
  rateCard?: RateCardAnalysisInput | null;
  /** Pre-loaded rules (if omitted and db+workspaceId supplied, loaded from DB) */
  activeRules?: ReadonlyArray<RuleDTO | RuleRow | SystemRuleMetadata> | null;
  /** Pre-loaded affiliate partner (if omitted and db+workspaceId+affiliatePartnerId supplied, loaded from DB) */
  affiliatePartner?:
    | Pick<AffiliatePartnerDTO, 'id' | 'name' | 'compModel' | 'riskRating'>
    | Pick<AffiliatePartnerRow, 'id' | 'name' | 'compModel' | 'riskRating'>
    | null;
  affiliatePartnerId?: string | null;
  /** Optional DB handle for automatic workspace rate card / rules / partner lookup */
  db?: DbOrTx;
  workspaceId?: string;
  /** Cookie header / Next.js cookies() store for Tier B / Tier A credential lookup */
  cookieInput?: CookieInput;
  /** Explicit credentials override (useful for unit tests or pre-resolved callers) */
  credentials?: EffectiveLlmCredentials | null;
  /** Optional fetch & timeout overrides for Stage 3 LLM calls */
  llmFetchImpl?: typeof fetch;
  llmTimeoutMs?: number;
  now?: Date;
}

export interface ComplianceAnalysisResult extends AnalyzeResultDTO {
  qaAuditSample: boolean;
  evaluatedRuleIds: string[];
  llmModelUsed: string | null;
}

function normalizeRateCardToDto(
  rateCard: RateCardAnalysisInput | null | undefined,
): RateCardEntryDTO | null {
  if (!rateCard) return null;
  if ('workspaceId' in rateCard && rateCard.workspaceId !== undefined) {
    return mapRateCardRowToDTO({
      workspaceId: rateCard.workspaceId,
      id: rateCard.id,
      product: rateCard.product,
      productName: rateCard.productName,
      minApr: rateCard.minApr ?? null,
      maxApr: rateCard.maxApr ?? null,
      baseRate: rateCard.baseRate ?? null,
      introApr: rateCard.introApr ?? null,
      introMonths: rateCard.introMonths ?? null,
      originationFeeMinPct: rateCard.originationFeeMinPct ?? null,
      originationFeeMaxPct: rateCard.originationFeeMaxPct ?? null,
      annualFee: rateCard.annualFee ?? null,
      repLoanAmount: rateCard.repLoanAmount ?? null,
      repTermMonths: rateCard.repTermMonths ?? null,
      repMonthlyPayment: rateCard.repMonthlyPayment ?? null,
      repExampleText: rateCard.repExampleText,
      promoExpiresAt: rateCard.promoExpiresAt ?? null,
      effectiveAt: rateCard.effectiveAt,
      version: rateCard.version ?? 1,
      updatedBy: rateCard.updatedBy ?? 'Compliance Team',
      updatedAt: rateCard.updatedAt,
    });
  }
  return {
    id: rateCard.id,
    product: rateCard.product as Product,
    productName: rateCard.productName,
    minApr: rateCard.minApr ?? null,
    maxApr: rateCard.maxApr ?? null,
    baseRate: rateCard.baseRate ?? null,
    introApr: rateCard.introApr ?? null,
    introMonths: rateCard.introMonths ?? null,
    originationFeeMinPct: rateCard.originationFeeMinPct ?? null,
    originationFeeMaxPct: rateCard.originationFeeMaxPct ?? null,
    annualFee: rateCard.annualFee ?? null,
    repLoanAmount: rateCard.repLoanAmount ?? null,
    repTermMonths: rateCard.repTermMonths ?? null,
    repMonthlyPayment: rateCard.repMonthlyPayment ?? null,
    repExampleText: rateCard.repExampleText,
    promoExpiresAt: rateCard.promoExpiresAt ?? null,
    effectiveAt: rateCard.effectiveAt,
    version: rateCard.version ?? 1,
    updatedBy: rateCard.updatedBy ?? 'Compliance Team',
    updatedAt: rateCard.updatedAt,
  };
}

function normalizeRuleToDto(
  rule: RuleDTO | RuleRow | SystemRuleMetadata,
): RuleDTO {
  if ('productsJson' in rule) {
    return {
      id: rule.id,
      name: rule.name,
      domain: rule.domain as RuleDomain,
      products: safeJsonParse<Array<Product | 'ALL'>>(rule.productsJson, ['ALL']),
      channels: safeJsonParse<Array<Channel | 'ALL'>>(rule.channelsJson, ['ALL']),
      severity: rule.severity as Severity,
      statutoryCitation: rule.statutoryCitation,
      description: rule.description,
      detectionType: rule.detectionType as DetectionType,
      detectorConfig: safeJsonParse<Record<string, unknown>>(
        rule.detectorConfigJson,
        {},
      ),
      suggestedFixTemplate: rule.suggestedFixTemplate ?? null,
      recommendedDisclosureId: rule.recommendedDisclosureId ?? null,
      isSystem: Boolean(rule.isSystem),
      isActive: Boolean(rule.isActive),
      createdAt: rule.createdAt,
      updatedAt: rule.updatedAt,
    };
  }

  if ('createdAt' in rule) {
    return rule;
  }

  const nowIso = new Date().toISOString();
  return {
    id: rule.id,
    name: rule.name,
    domain: rule.domain,
    products: [...rule.products],
    channels: [...rule.channels],
    severity: rule.severity,
    statutoryCitation: rule.statutoryCitation,
    description: rule.description,
    detectionType: rule.detectionType,
    detectorConfig: { ...rule.detectorConfig },
    suggestedFixTemplate: rule.suggestedFixTemplate,
    recommendedDisclosureId: rule.recommendedDisclosureId,
    isSystem: rule.isSystem,
    isActive: rule.isActive,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

function ruleAppliesToContext(
  rule: RuleDTO,
  product: Product,
  channel: Channel,
): boolean {
  if (!rule.isActive) return false;
  const productMatches =
    rule.products.includes('ALL') || rule.products.includes(product);
  const channelMatches =
    rule.channels.includes('ALL') || rule.channels.includes(channel);
  return productMatches && channelMatches;
}

function toDraftFinding(finding: VerifiedLlmFinding): DraftFinding {
  return {
    ruleId: finding.ruleId,
    ruleName: finding.ruleName,
    ruleDomain: finding.ruleDomain,
    source: FindingSource.HYBRID_LLM,
    severity: finding.severity,
    title: finding.title,
    explanation: finding.explanation,
    statutoryCitation: finding.statutoryCitation,
    exactQuote: finding.exactQuote,
    spanStart: finding.spanStart,
    spanEnd: finding.spanEnd,
    suggestedRewrite: finding.suggestedRewrite,
    recommendedDisclosureId: finding.recommendedDisclosureId,
    quarantinedPayload: null,
    status: finding.status,
    dismissRationaleCode: null,
    dismissRationaleNote: null,
    dismissedBy: null,
    dismissedByRole: null,
    dismissedAt: null,
  };
}

/**
 * Stage 5: Deterministic Dominance Merger.
 * Invariants:
 *  1. Every deterministic finding is unconditionally preserved.
 *  2. LLM output can NEVER remove a deterministic finding or lower its severity.
 *  3. Strict deduplication: at most 1 finding per `ruleId`.
 *  4. Net-new grounded LLM findings are appended only for ruleIds not already
 *     flagged deterministically.
 */
export function mergeDeterministicAndLlmFindings(
  deterministicFindings: readonly DraftFinding[],
  verifiedLlmFindings: readonly VerifiedLlmFinding[],
): DraftFinding[] {
  const byRuleId = new Map<string, DraftFinding>();

  for (const det of deterministicFindings) {
    const existing = byRuleId.get(det.ruleId);
    if (
      !existing ||
      SEVERITY_RANK[det.severity] > SEVERITY_RANK[existing.severity]
    ) {
      byRuleId.set(det.ruleId, det);
    }
  }

  for (const llm of verifiedLlmFindings) {
    // Deterministic dominance: never replace or downgrade a deterministic finding
    if (byRuleId.has(llm.ruleId)) {
      continue;
    }
    byRuleId.set(llm.ruleId, toDraftFinding(llm));
  }

  return Array.from(byRuleId.values()).sort((a, b) => {
    const sevDiff = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
    if (sevDiff !== 0) return sevDiff;
    const aIsLlm = a.source === FindingSource.HYBRID_LLM ? 1 : 0;
    const bIsLlm = b.source === FindingSource.HYBRID_LLM ? 1 : 0;
    if (aIsLlm !== bIsLlm) return aIsLlm - bIsLlm;
    return a.ruleId.localeCompare(b.ruleId);
  });
}

/**
 * Executes ClearPath Review's unified 5-stage compliance analysis pipeline.
 * - `mode: 'preflight'` runs Stages 1, 2, and 5 strictly in <50ms deterministic TS.
 * - `mode: 'full'` additionally invokes Stage 3 (spotlighted tool-less LLM) and
 *   Stage 4 (quote & rule grounding gate) when credentials are available, failing
 *   closed to `DETERMINISTIC_FALLBACK` on any error/timeout/invalid schema.
 */
export async function runComplianceAnalysis(
  input: RunComplianceAnalysisInput,
): Promise<ComplianceAnalysisResult> {
  const startedAt = Date.now();
  const now = input.now ?? new Date();
  const mode = input.mode ?? 'preflight';
  const contentFormat = input.contentFormat ?? ContentFormat.PLAIN_TEXT;

  // Optional DB hydration when caller passes db + workspaceId without pre-loaded context
  let resolvedRateCard: RateCardAnalysisInput | null | undefined =
    input.rateCard;
  let resolvedRules:
    | ReadonlyArray<RuleDTO | RuleRow | SystemRuleMetadata>
    | null
    | undefined = input.activeRules;
  let resolvedPartner = input.affiliatePartner;

  if (input.db && input.workspaceId) {
    const wsId = input.workspaceId;

    if (resolvedRateCard === undefined) {
      const [rcRow] = await input.db
        .select()
        .from(rateCardEntries)
        .where(
          and(
            eq(rateCardEntries.workspaceId, wsId),
            eq(rateCardEntries.product, input.product),
          ),
        )
        .limit(1);
      resolvedRateCard = rcRow ?? null;
    }

    if (resolvedRules === undefined) {
      const ruleRows = await input.db
        .select()
        .from(rules)
        .where(eq(rules.workspaceId, wsId));
      resolvedRules = ruleRows.length > 0 ? ruleRows : SYSTEM_RULES_METADATA;
    }

    if (resolvedPartner === undefined && input.affiliatePartnerId) {
      const [partnerRow] = await input.db
        .select()
        .from(affiliatePartners)
        .where(
          and(
            eq(affiliatePartners.workspaceId, wsId),
            eq(affiliatePartners.id, input.affiliatePartnerId),
          ),
        )
        .limit(1);
      resolvedPartner = partnerRow ?? null;
    }
  }

  const rateCardDto = normalizeRateCardToDto(resolvedRateCard);
  const allRuleDtos: RuleDTO[] = (
    resolvedRules && resolvedRules.length > 0
      ? resolvedRules
      : SYSTEM_RULES_METADATA
  ).map(normalizeRuleToDto);

  // --------------------------------------------------------------------------
  // Stage 1: Dual-Channel HTML/Unicode Sanitizer
  // --------------------------------------------------------------------------
  const sanitizeResult = sanitizeAndExtractHtml(input.rawContent, contentFormat);
  const contentSha256 = sha256Hex(input.rawContent);

  // --------------------------------------------------------------------------
  // Stage 2: Deterministic Hard-Stop Rules + Live Rate-Card Drift (<50ms)
  // --------------------------------------------------------------------------
  const deterministicOutput = runDeterministicRules({
    product: input.product,
    channel: input.channel,
    rawContent: input.rawContent,
    canonicalText: sanitizeResult.visibleCanonicalText,
    format: contentFormat,
    metadata: input.metadata,
    channelFields: input.channelFields,
    rateCard: rateCardDto,
    affiliatePartner: resolvedPartner,
    activeRules: allRuleDtos,
    securityTelemetry: sanitizeResult.securityTelemetry,
    sanitizeResult,
    now,
  });

  // --------------------------------------------------------------------------
  // Stage 3 & Stage 4: Quarantined Spotlighted LLM Semantic Audit + Grounding
  // --------------------------------------------------------------------------
  let engineMode: EngineMode = EngineMode.DETERMINISTIC_ONLY;
  let llmInvoked = false;
  let llmQuotedDrops = 0;
  let llmDurationMs: number | undefined;
  let llmModelUsed: string | null = null;
  let spotlightNonce: string | null = null;
  let applicableRuleCount = allRuleDtos.filter((r) =>
    ruleAppliesToContext(r, input.product, input.channel),
  ).length;
  let degradedFallbackReason: string | null = null;
  let verifiedLlmFindings: VerifiedLlmFinding[] = [];

  if (mode === 'full') {
    const creds =
      input.credentials !== undefined && input.credentials !== null
        ? input.credentials
        : getEffectiveLlmCredentials(input.cookieInput);

    if (creds.mode === EngineMode.DETERMINISTIC_FALLBACK) {
      engineMode = EngineMode.DETERMINISTIC_FALLBACK;
      degradedFallbackReason =
        creds.degradedReason ??
        'AI semantic layer unavailable; failed closed to deterministic compliance engine.';
    } else if (
      (creds.mode === EngineMode.HYBRID_OAUTH ||
        creds.mode === EngineMode.HYBRID_SERVER) &&
      creds.apiKey
    ) {
      let quotaAllowed = true;
      if (creds.mode === EngineMode.HYBRID_SERVER && !input.credentials) {
        quotaAllowed = consumeServerDemoQuota();
      }

      if (!quotaAllowed) {
        engineMode = EngineMode.DETERMINISTIC_FALLBACK;
        degradedFallbackReason =
          'Server demo hourly AI quota reached (30/hr). Connect your own model via OpenRouter OAuth for unlimited scans.';
      } else {
        // Closed allowlist of active rules applicable to this product + channel
        // (SEC-CLOAK-01 and RATE-DRIFT-01 are strictly deterministic system detectors)
        const applicableRules = allRuleDtos.filter(
          (r) =>
            ruleAppliesToContext(r, input.product, input.channel) &&
            r.id !== 'SEC-CLOAK-01',
        );
        applicableRuleCount = applicableRules.length;
        const applicableRulesById = new Map<string, RuleDTO>(
          applicableRules.map((r) => [r.id, r]),
        );

        const llmResult = await runQuarantinedSemanticAudit({
          visibleCanonicalText: sanitizeResult.visibleCanonicalText,
          product: input.product,
          channel: input.channel,
          activeRules: applicableRules,
          rateCard: rateCardDto,
          credentials: creds,
          timeoutMs: input.llmTimeoutMs,
          fetchImpl: input.llmFetchImpl,
        });

        llmInvoked = true;
        llmDurationMs = llmResult.durationMs;
        llmModelUsed = llmResult.modelUsed;
        spotlightNonce = llmResult.nonce;

        if (!llmResult.ok) {
          // Fail-closed: degrade cleanly to DETERMINISTIC_FALLBACK
          engineMode = EngineMode.DETERMINISTIC_FALLBACK;
          degradedFallbackReason =
            llmResult.degradedReason ??
            'LLM semantic audit failed; failed closed to deterministic engine.';
        } else {
          engineMode = creds.mode;
          const grounding = verifyLlmFindings(
            llmResult.rawFindings,
            sanitizeResult.visibleCanonicalText,
            applicableRulesById,
          );
          verifiedLlmFindings = grounding.verified;
          llmQuotedDrops = grounding.droppedCount;
        }
      }
    }
  }

  // --------------------------------------------------------------------------
  // Stage 5: Deterministic Dominance Merger + Deterministic Risk & Routing
  // --------------------------------------------------------------------------
  const mergedFindings = mergeDeterministicAndLlmFindings(
    deterministicOutput.findings,
    verifiedLlmFindings,
  );

  const cleanPassBadge =
    mergedFindings.length === 0 ? deterministicOutput.cleanPassBadge : null;

  const metaOfferExpiry =
    input.metadata &&
    typeof input.metadata === 'object' &&
    'offerExpiresAt' in input.metadata &&
    typeof input.metadata.offerExpiresAt === 'string'
      ? input.metadata.offerExpiresAt
      : null;

  const resolvedExpiresAt = input.expiresAt ?? metaOfferExpiry;

  // DETERMINISTIC_FALLBACK always blocks Tier-0 Fast-Track auto-approve
  const autoApproveBlocked =
    sanitizeResult.autoApproveBlocked ||
    engineMode === EngineMode.DETERMINISTIC_FALLBACK;

  const routing = computeRiskAndRouting({
    findings: mergedFindings,
    channel: input.channel,
    product: input.product,
    affiliateRiskRating:
      (resolvedPartner?.riskRating as PartnerRiskRating | undefined) ?? null,
    hasCriticalOverride: input.hasCriticalOverride,
    expiresAt: resolvedExpiresAt,
    engineMode,
    autoApproveBlocked,
    assetId: input.assetId,
    now,
  });

  const modelPolicy = llmInvoked
    ? `${llmModelUsed ?? 'llm'} · tools=0 · read-only · temp=0 · allowlist=${applicableRuleCount} rules`
    : `deterministic-only · ${deterministicOutput.evaluatedRuleIds.length} active statutory & rate-card rules`;

  const visibleExcerpt = sanitizeResult.visibleCanonicalText
    ? sanitizeResult.visibleCanonicalText.slice(0, 600)
    : null;
  const rawSnippet = input.rawContent ? input.rawContent.slice(0, 800) : null;

  const securityTelemetry: SecurityTelemetry = {
    ...sanitizeResult.securityTelemetry,
    cloakingBlockedTier0:
      sanitizeResult.securityTelemetry.cloakingBlockedTier0 ||
      autoApproveBlocked,
    llmInvoked,
    llmQuotedDrops,
    llmDurationMs,
    engineDurationMs: Math.max(1, Date.now() - startedAt),
    degradedFallbackReason,
    spotlightNonce,
    deterministicFloorApplied: routing.appliedFloor,
    visibleExcerpt,
    rawSnippet,
    modelPolicy,
  };

  return {
    engineMode,
    canonicalText: sanitizeResult.visibleCanonicalText,
    contentSha256,
    extractedClaims: deterministicOutput.extractedClaims,
    findings: mergedFindings,
    riskScore: routing.riskScore,
    riskTier: routing.riskTier,
    cleanPassBadge,
    slaTargetHours: routing.slaTargetHours,
    securityTelemetry,
    rateCardUsed: rateCardDto,
    qaAuditSample: routing.qaAuditSample,
    evaluatedRuleIds: deterministicOutput.evaluatedRuleIds,
    llmModelUsed,
  };
}
