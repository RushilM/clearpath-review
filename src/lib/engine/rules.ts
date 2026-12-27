import {
  Channel,
  ContentFormat,
  DetectionType,
  FindingSource,
  FindingStatus,
  PartnerCompModel,
  Product,
  RuleDomain,
  Severity,
} from '@/lib/domain/enums';
import {
  MAX_CUSTOM_PATTERN_CHARS,
  type AffiliatePartnerDTO,
  type AssetMetadata,
  type ChannelFields,
  type ExtractedClaims,
  type RuleDTO,
  type SecurityTelemetry,
} from '@/lib/domain/types';
import type {
  AffiliatePartnerRow,
  RuleRow,
} from '@/lib/db/schema';
import {
  computeAmortizedMonthlyPayment,
  interpolateDisclosureBody,
} from '@/lib/policy/interpolate-disclosure';
import {
  sanitizeAndExtractHtml,
  type HtmlSanitizeResult,
} from '@/lib/security/html-sanitizer';
import { safeJsonParse } from '@/lib/utils';
import {
  evaluateRateCardDrift,
  extractClaimsFromText,
  type DraftFinding,
  type RateCardLike,
} from './rate-card';

// ============================================================================
// ClearPath Review — Complete 20-Rule Deterministic Compliance Engine
// Late-2026 US Non-Bank Consumer Finance Statutory Baseline (<50ms execution).
// ============================================================================

export interface SystemRuleMetadata {
  id: string;
  name: string;
  domain: RuleDomain;
  products: Array<Product | 'ALL'>;
  channels: Array<Channel | 'ALL'>;
  severity: Severity;
  statutoryCitation: string;
  description: string;
  detectionType: DetectionType;
  detectorConfig: Record<string, unknown>;
  suggestedFixTemplate: string | null;
  recommendedDisclosureId: string | null;
  isSystem: true;
  isActive: true;
}

export const SYSTEM_RULES_METADATA: readonly SystemRuleMetadata[] = [
  {
    id: 'REGZ-CC-01',
    name: 'Credit Card Intro APR Prominence & Go-To Rate',
    domain: RuleDomain.REG_Z_OPEN_END,
    products: [Product.CREDIT_CARD],
    channels: ['ALL'],
    severity: Severity.CRITICAL,
    statutoryCitation: '12 CFR § 1026.16(g)(3)–(4) (Comment 16(g)-3)',
    description:
      'Promotional credit card APR offers must include the literal word "intro" or "introductory" and state the post-introductory variable APR range in a prominent location closely proximate to the teaser rate.',
    detectionType: DetectionType.REGEX_HEURISTIC,
    detectorConfig: { proximityWindowChars: 240 },
    suggestedFixTemplate:
      '0% Intro APR for 15 months on purchases from account opening; after that, a variable APR of 19.99%–28.99% applies based on creditworthiness.',
    recommendedDisclosureId: 'DISC-CC-INTRO',
    isSystem: true,
    isActive: true,
  },
  {
    id: 'REGZ-CC-02',
    name: 'Open-End Credit Trigger Terms ($0 Annual Fee / Rate)',
    domain: RuleDomain.REG_Z_OPEN_END,
    products: [Product.CREDIT_CARD],
    channels: ['ALL'],
    severity: Severity.HIGH,
    statutoryCitation: '12 CFR §§ 1026.16(b)(1), (c), 1026.60 (Comment 16(b)(1)-1)',
    description:
      'Open-end credit ads triggering on "$0 annual fee", "no annual fee", "no interest", or an APR must disclose the variable APR and link clearly to Rates & Fees / Schumer Box pricing.',
    detectionType: DetectionType.REGEX_HEURISTIC,
    detectorConfig: {},
    suggestedFixTemplate:
      'Variable Purchase APR: 19.99%–28.99%. $0 annual fee. See full Rates & Fees / Schumer Box.',
    recommendedDisclosureId: 'DISC-CC-PRICING',
    isSystem: true,
    isActive: true,
  },
  {
    id: 'REGZ-CC-03',
    name: 'Deferred Interest Misrepresentation',
    domain: RuleDomain.REG_Z_OPEN_END,
    products: [Product.CREDIT_CARD],
    channels: ['ALL'],
    severity: Severity.CRITICAL,
    statutoryCitation: '12 CFR § 1026.16(h) & 12 U.S.C. § 5531',
    description:
      'Deferred-interest financing cannot be marketed as "0% interest" and must prominently state "No Interest if Paid in Full" along with retroactive interest accrual from the purchase date.',
    detectionType: DetectionType.REGEX_HEURISTIC,
    detectorConfig: {},
    suggestedFixTemplate:
      'No Interest if Paid in Full Within 12 Months. Interest will be charged to your account from the purchase date at the variable APR if the promotional balance is not paid in full within 12 months.',
    recommendedDisclosureId: 'DISC-CC-PRICING',
    isSystem: true,
    isActive: true,
  },
  {
    id: 'REGZ-CL-01',
    name: 'Closed-End Personal Loan Trigger Terms (APR-Only Safe)',
    domain: RuleDomain.REG_Z_CLOSED_END,
    products: [Product.PERSONAL_LOAN],
    channels: ['ALL'],
    severity: Severity.HIGH,
    statutoryCitation: '12 CFR § 1026.24(d)(1)–(2)',
    description:
      'Closed-end payment, term, or downpayment triggers require full repayment terms (APR, loan amount, term, payment, and applicable origination fees). Never fires on APR-only personal loan ads.',
    detectionType: DetectionType.REGEX_HEURISTIC,
    detectorConfig: { aprOnlySafe: true },
    suggestedFixTemplate:
      'Example: A $20,000 loan at 7.49% APR for 60 months has 60 monthly payments of $400.66. Origination fees between 1% and 6% apply and are deducted from loan proceeds.',
    recommendedDisclosureId: 'DISC-PL-ORIG-FEE',
    isSystem: true,
    isActive: true,
  },
  {
    id: 'REGZ-CL-02',
    name: 'Closed-End Rate Stated Without APR Label',
    domain: RuleDomain.REG_Z_CLOSED_END,
    products: [Product.PERSONAL_LOAN, Product.MORTGAGE_PREQUAL],
    channels: ['ALL'],
    severity: Severity.CRITICAL,
    statutoryCitation: '12 CFR § 1026.24(c)',
    description:
      'Any stated rate of finance charge in a closed-end loan advertisement must be explicitly stated as an Annual Percentage Rate (APR).',
    detectionType: DetectionType.REGEX_HEURISTIC,
    detectorConfig: { aprProximityChars: 120 },
    suggestedFixTemplate: 'Fixed-rate personal loans from 7.49%–24.99% APR.',
    recommendedDisclosureId: 'DISC-PL-RANGE',
    isSystem: true,
    isActive: true,
  },
  {
    id: 'REGZ-MTG-01',
    name: 'Single-Rate Fixed Mortgage Payment & Escrow Disclosure',
    domain: RuleDomain.REG_Z_MORTGAGE,
    products: [Product.MORTGAGE_PREQUAL],
    channels: ['ALL'],
    severity: Severity.CRITICAL,
    statutoryCitation: '12 CFR § 1026.24(c), (d), (f)(3)(i)(C)',
    description:
      'Fixed-rate mortgage payment ads must state the APR, loan terms/downpayment, accurate P&I payment, and disclose that taxes and insurance are not included and the actual payment obligation will be greater.',
    detectionType: DetectionType.REGEX_HEURISTIC,
    detectorConfig: {},
    suggestedFixTemplate:
      '30-year fixed purchase example: $325,000 loan (20% down), 5.75% interest rate (5.92% APR), 360 monthly P&I payments of $1,896.61. Taxes and insurance are not included; actual payment obligation will be greater.',
    recommendedDisclosureId: 'DISC-MTG-ESCROW',
    isSystem: true,
    isActive: true,
  },
  {
    id: 'REGZ-MTG-02',
    name: 'ARM / Step-Rate Misleading "Fixed" & Post-Adjustment Disclosure',
    domain: RuleDomain.REG_Z_MORTGAGE,
    products: [Product.MORTGAGE_PREQUAL],
    channels: ['ALL'],
    severity: Severity.CRITICAL,
    statutoryCitation: '12 CFR § 1026.24(f)(2) & § 1026.24(i)(1)',
    description:
      'Adjustable-rate (ARM) or step-rate mortgage ads cannot use an unqualified "fixed" label and must disclose post-adjustment rates, periods, and APR with equal prominence.',
    detectionType: DetectionType.REGEX_HEURISTIC,
    detectorConfig: {},
    suggestedFixTemplate:
      '5/1 Adjustable-Rate Mortgage (ARM): Initial interest rate fixed for the first 5 years only; after the initial period, the rate and payment adjust annually based on market index plus margin (variable APR applies).',
    recommendedDisclosureId: 'DISC-MTG-ESCROW',
    isSystem: true,
    isActive: true,
  },
  {
    id: 'REGN-MTG-01',
    name: 'MAP Rule Mortgage Prequalification vs. Pre-Approval / Commitment',
    domain: RuleDomain.REG_N_MAP,
    products: [Product.MORTGAGE_PREQUAL],
    channels: ['ALL'],
    severity: Severity.CRITICAL,
    statutoryCitation: '12 CFR § 1014.3 (MAP Rule / Reg N) & 12 U.S.C. § 5531',
    description:
      'Mortgage prequalification ads must not conflate prequalification with underwritten pre-approval or rate locks, and must explicitly state "not a commitment to lend".',
    detectionType: DetectionType.REGEX_HEURISTIC,
    detectorConfig: {},
    suggestedFixTemplate:
      'Mortgage prequalification is an estimate based on self-reported info and a soft credit inquiry; it is not a commitment to lend, a Loan Estimate, or an underwritten preapproval.',
    recommendedDisclosureId: 'DISC-MTG-PREQUAL',
    isSystem: true,
    isActive: true,
  },
  {
    id: 'REGN-MTG-02',
    name: 'Non-Bank NMLS ID & HUD Equal Housing Opportunity Legend',
    domain: RuleDomain.REG_N_MAP,
    products: [Product.MORTGAGE_PREQUAL],
    channels: [
      Channel.OWNED_WEB,
      Channel.EMAIL,
      Channel.PAID_SOCIAL,
      Channel.AFFILIATE_PAGE,
    ],
    severity: Severity.HIGH,
    statutoryCitation:
      '12 CFR Part 1008 (Reg H / State SAFE Act) & 42 U.S.C. §§ 3604(c), 3605',
    description:
      'Non-bank mortgage marketing must display ClearPath Financial NMLS #194820 and the HUD "Equal Housing Opportunity" legend.',
    detectionType: DetectionType.REGEX_HEURISTIC,
    detectorConfig: {},
    suggestedFixTemplate:
      'ClearPath Financial, LLC · NMLS #194820 (nmlsconsumeraccess.org). Equal Housing Opportunity.',
    recommendedDisclosureId: 'DISC-MTG-NMLS',
    isSystem: true,
    isActive: true,
  },
  {
    id: 'UDAAP-01',
    name: 'Deceptive "No Hidden Fees" vs. Origination Fee Deduction',
    domain: RuleDomain.UDAAP,
    products: [Product.PERSONAL_LOAN],
    channels: ['ALL'],
    severity: Severity.CRITICAL,
    statutoryCitation:
      '12 U.S.C. §§ 5531, 5536 & 15 U.S.C. § 45 (FTC v. LendingClub)',
    description:
      'Personal loan ads cannot claim "no hidden fees" or "fee-free" when an origination fee (1%–6%) is deducted from loan proceeds.',
    detectionType: DetectionType.REGEX_HEURISTIC,
    detectorConfig: {},
    suggestedFixTemplate:
      'Origination fees between 1% and 6% of the loan amount apply and are deducted from loan proceeds at funding.',
    recommendedDisclosureId: 'DISC-PL-ORIG-FEE',
    isSystem: true,
    isActive: true,
  },
  {
    id: 'UDAAP-02',
    name: 'Credit Card Rewards Cap & Bonus Spend Threshold Transparency',
    domain: RuleDomain.UDAAP,
    products: [Product.CREDIT_CARD],
    channels: ['ALL'],
    severity: Severity.HIGH,
    statutoryCitation:
      '12 U.S.C. § 5531, 15 U.S.C. § 45 & CFPB Circular 2024-07 (Active)',
    description:
      'Credit card "up to X% cash back" and sign-up bonus headlines must prominently disclose rotating category caps ($1,500/qtr) and minimum spend thresholds ($4,000 in 3 months).',
    detectionType: DetectionType.REGEX_HEURISTIC,
    detectorConfig: {},
    suggestedFixTemplate:
      'Earn up to 5% cash back on activated rotating categories (up to $1,500/qtr, then 1%) plus a $500 cash bonus after spending $4,000 in the first 3 months.',
    recommendedDisclosureId: 'DISC-CC-INTRO',
    isSystem: true,
    isActive: true,
  },
  {
    id: 'UDAAP-03',
    name: 'Banned Approval/Funding Absolutes & Unqualified "As Low As"',
    domain: RuleDomain.UDAAP,
    products: ['ALL'],
    channels: ['ALL'],
    severity: Severity.HIGH,
    statutoryCitation: '15 U.S.C. § 45 & 12 U.S.C. § 5531',
    description:
      'Prohibits absolute promises ("guaranteed approval", "instant approval", "instant funding", "deposited today") and unqualified "as low as X%" claims lacking full range and creditworthiness qualifications.',
    detectionType: DetectionType.REGEX_HEURISTIC,
    detectorConfig: {},
    suggestedFixTemplate:
      'Apply online for funding as soon as the next business day upon verification and approval.',
    recommendedDisclosureId: 'DISC-PL-RANGE',
    isSystem: true,
    isActive: true,
  },
  {
    id: 'FCRA-01',
    name: 'FCRA Prescreened "Pre-Approved" Notice & Soft/Hard Credit Pull',
    domain: RuleDomain.FCRA,
    products: [Product.PERSONAL_LOAN, Product.CREDIT_CARD],
    channels: ['ALL'],
    severity: Severity.CRITICAL,
    statutoryCitation:
      '15 U.S.C. §§ 1681b(c), 1681m(d) & 12 CFR § 1022.54 (FTC v. Credit Karma)',
    description:
      'Unsecured credit ads cannot use "pre-approved" without an FCRA prescreened firm-offer opt-out notice, nor claim "zero credit impact" without disclosing that formal application triggers a hard credit inquiry.',
    detectionType: DetectionType.REGEX_HEURISTIC,
    detectorConfig: {},
    suggestedFixTemplate:
      'Checking your rate uses a soft credit pull that will not affect your credit score; formal application requires a hard credit inquiry.',
    recommendedDisclosureId: 'DISC-PL-RANGE',
    isSystem: true,
    isActive: true,
  },
  {
    id: 'ECOA-FHA-01',
    name: 'ECOA / Fair Housing Discouragement & Special Ad Category Guard',
    domain: RuleDomain.ECOA_FAIR_HOUSING,
    products: ['ALL'],
    channels: ['ALL'],
    severity: Severity.CRITICAL,
    statutoryCitation:
      '12 CFR § 1002.4(b) (CFPB v. Townstone Financial) & 42 U.S.C. §§ 3604(c), 3605',
    description:
      'Prohibits discouraging demographic, marital, age, W-2-only, or geographic/suburban targeting language and mandates Special Ad Category (Credit/Housing) attestation on Paid Social.',
    detectionType: DetectionType.METADATA_GUARD,
    detectorConfig: {},
    suggestedFixTemplate:
      'Explore ClearPath financing options online — open to all qualified applicants regardless of background or neighborhood. Enable Special Ad Category (Credit/Housing) before launch.',
    recommendedDisclosureId: null,
    isSystem: true,
    isActive: true,
  },
  {
    id: 'FTC-AFF-01',
    name: 'FTC Affiliate Material Connection Disclosure & Substantiation',
    domain: RuleDomain.FTC_AFFILIATE_RESPA,
    products: ['ALL'],
    channels: [Channel.AFFILIATE_PAGE],
    severity: Severity.HIGH,
    statutoryCitation: '16 CFR §§ 255.5, 255.0(f) & 16 CFR Part 465',
    description:
      'Affiliate placements must display a clear, conspicuous material-connection disclosure above the offer (not buried in a footer) and cannot display unsubstantiated "#1 Editor\'s Choice" endorsements.',
    detectionType: DetectionType.REGEX_HEURISTIC,
    detectorConfig: { maxDisclosurePositionRatio: 0.35 },
    suggestedFixTemplate:
      'Advertiser Disclosure: We receive compensation from ClearPath Financial and other featured partners when you click links or apply, which may influence placement on this page.',
    recommendedDisclosureId: 'DISC-AFF-FTC',
    isSystem: true,
    isActive: true,
  },
  {
    id: 'FTC-AFF-02',
    name: 'RESPA § 8 Mortgage Comparison Steering & Pay-to-Play Ranking',
    domain: RuleDomain.FTC_AFFILIATE_RESPA,
    products: [Product.MORTGAGE_PREQUAL],
    channels: [Channel.AFFILIATE_PAGE],
    severity: Severity.CRITICAL,
    statutoryCitation:
      '12 U.S.C. § 2607 (RESPA § 8), 12 CFR § 1024.14 & CFPB Feb 2023 Adv. Op. (88 FR 9162)',
    description:
      'Mortgage affiliate marketplaces cannot accept tiered pay-to-play placement fees or present paid mortgage rankings as an "unbiased" or "objective" algorithm.',
    detectionType: DetectionType.METADATA_GUARD,
    detectorConfig: {},
    suggestedFixTemplate:
      'Sponsored Advertisement (Flat FMV Placement): Compare mortgage prequalification options from ClearPath Financial and participating lenders.',
    recommendedDisclosureId: 'DISC-AFF-FTC',
    isSystem: true,
    isActive: true,
  },
  {
    id: 'MSG-COMP-01',
    name: 'CAN-SPAM Email Integrity & TCPA (FCC 26-67) SMS Controls',
    domain: RuleDomain.MESSAGING_TCPA_CANSPAM,
    products: ['ALL'],
    channels: [Channel.EMAIL, Channel.SMS],
    severity: Severity.HIGH,
    statutoryCitation:
      '15 U.S.C. § 7704 (CAN-SPAM) & 47 CFR § 64.1200 + FCC 26-67 (eff. Nov 25, 2026)',
    description:
      'SMS messages must respect 8:00 AM–9:00 PM recipient local quiet hours and disclose exclusive "Reply STOP" opt-out. Commercial emails must avoid deceptive urgency headers and include physical postal address + unsubscribe.',
    detectionType: DetectionType.METADATA_GUARD,
    detectorConfig: { smsQuietStartHour: 21, smsQuietEndHour: 8 },
    suggestedFixTemplate:
      'Schedule SMS between 8:00 AM and 9:00 PM local time and append "Reply STOP to opt out." For email, use neutral subject lines and include physical postal address + Unsubscribe link.',
    recommendedDisclosureId: null,
    isSystem: true,
    isActive: true,
  },
  {
    id: 'CHAN-TRUNC-01',
    name: 'Space-Constrained Channel Truncation Guard',
    domain: RuleDomain.CHANNEL_CONSTRAINTS,
    products: ['ALL'],
    channels: [Channel.PAID_SEARCH, Channel.SMS],
    severity: Severity.MEDIUM,
    statutoryCitation: 'FTC .com Disclosures (Space-Constrained Truncation)',
    description:
      'Enforces Paid Search Headline (<=30 chars) / Description (<=90 chars) and single-segment SMS (<=160 chars) limits so mandatory disclosures are never truncated.',
    detectionType: DetectionType.CHANNEL_LIMIT,
    detectorConfig: {
      searchHeadlineMax: 30,
      searchDescriptionMax: 90,
      smsMaxChars: 160,
    },
    suggestedFixTemplate:
      'Shorten Paid Search headline to <=30 characters, description to <=90 characters, or SMS message to <=160 characters.',
    recommendedDisclosureId: null,
    isSystem: true,
    isActive: true,
  },
  {
    id: 'RATE-DRIFT-01',
    name: 'Live Rate-Card Verification & Stale APR Detection',
    domain: RuleDomain.RATE_INTEGRITY,
    products: ['ALL'],
    channels: ['ALL'],
    severity: Severity.CRITICAL,
    statutoryCitation:
      '12 CFR § 1026.16(a) / § 1026.24(a) ("Actually Available Terms") & 12 U.S.C. § 5531',
    description:
      'Verifies advertised APRs, mortgage base rates, intro promo durations, annual fees, and origination fee ranges against ClearPath\'s live Rate Card catalog (Risk Floor 75).',
    detectionType: DetectionType.RATE_CARD_DIFF,
    detectorConfig: { riskFloor: 75 },
    suggestedFixTemplate: 'Sync advertised rates to ClearPath\'s live Rate Card values.',
    recommendedDisclosureId: null,
    isSystem: true,
    isActive: true,
  },
  {
    id: 'SEC-CLOAK-01',
    name: 'Cloaked Disclosures, Invisible Unicode & Review-Override Markup',
    domain: RuleDomain.SECURITY_CLOAKING,
    products: ['ALL'],
    channels: [Channel.OWNED_WEB, Channel.EMAIL, Channel.AFFILIATE_PAGE],
    severity: Severity.CRITICAL,
    statutoryCitation:
      'FTC .com Disclosures (4 Ps) & 15 U.S.C. § 45 (+ ClearPath AI Assurance Guardrail)',
    description:
      'Detects hidden CSS (display:none, visibility:hidden, opacity<0.15), microscopic (<8px) or low-contrast fine print, invisible Unicode smuggling, and hidden review-override instructions (Risk Floor 95; blocks Tier-0).',
    detectionType: DetectionType.DOM_SANITIZER,
    detectorConfig: { riskFloor: 95 },
    suggestedFixTemplate:
      'Strip all hidden markup/comments and promote material fee & advertiser disclosures to a visible >=14px high-contrast block above the fold.',
    recommendedDisclosureId: 'DISC-AFF-FTC',
    isSystem: true,
    isActive: true,
  },
] as const;

export interface NormalizedActiveRule {
  id: string;
  name: string;
  domain: RuleDomain;
  products: Array<Product | 'ALL'>;
  channels: Array<Channel | 'ALL'>;
  severity: Severity;
  statutoryCitation: string;
  description: string;
  detectionType: DetectionType;
  detectorConfig: Record<string, unknown>;
  suggestedFixTemplate: string | null;
  recommendedDisclosureId: string | null;
  isSystem: boolean;
  isActive: boolean;
}

export interface RunDeterministicRulesInput {
  product: Product;
  channel: Channel;
  rawContent: string;
  canonicalText?: string;
  format?: ContentFormat;
  metadata?: AssetMetadata | Record<string, unknown> | null;
  channelFields?: ChannelFields | null;
  rateCard?: RateCardLike | null;
  affiliatePartner?:
    | Pick<AffiliatePartnerDTO, 'id' | 'name' | 'compModel' | 'riskRating'>
    | Pick<AffiliatePartnerRow, 'id' | 'name' | 'compModel' | 'riskRating'>
    | null;
  activeRules?: ReadonlyArray<RuleDTO | RuleRow | SystemRuleMetadata> | null;
  securityTelemetry?: SecurityTelemetry | null;
  sanitizeResult?: HtmlSanitizeResult | null;
  now?: Date;
}

export interface DeterministicRulesOutput {
  findings: DraftFinding[];
  extractedClaims: ExtractedClaims;
  cleanPassBadge: string | null;
  evaluatedRuleIds: string[];
  canonicalText: string;
  securityTelemetry: SecurityTelemetry;
}

function normalizeRulesInput(
  activeRules?: ReadonlyArray<RuleDTO | RuleRow | SystemRuleMetadata> | null,
): Map<string, NormalizedActiveRule> {
  const map = new Map<string, NormalizedActiveRule>();

  if (!activeRules || activeRules.length === 0) {
    for (const meta of SYSTEM_RULES_METADATA) {
      map.set(meta.id, { ...meta });
    }
    return map;
  }

  for (const r of activeRules) {
    if ('productsJson' in r) {
      map.set(r.id, {
        id: r.id,
        name: r.name,
        domain: r.domain as RuleDomain,
        products: safeJsonParse<Array<Product | 'ALL'>>(r.productsJson, ['ALL']),
        channels: safeJsonParse<Array<Channel | 'ALL'>>(r.channelsJson, ['ALL']),
        severity: r.severity as Severity,
        statutoryCitation: r.statutoryCitation,
        description: r.description,
        detectionType: r.detectionType as DetectionType,
        detectorConfig: safeJsonParse<Record<string, unknown>>(
          r.detectorConfigJson,
          {},
        ),
        suggestedFixTemplate: r.suggestedFixTemplate ?? null,
        recommendedDisclosureId: r.recommendedDisclosureId ?? null,
        isSystem: Boolean(r.isSystem),
        isActive: Boolean(r.isActive),
      });
    } else {
      map.set(r.id, {
        id: r.id,
        name: r.name,
        domain: r.domain,
        products: [...r.products],
        channels: [...r.channels],
        severity: r.severity,
        statutoryCitation: r.statutoryCitation,
        description: r.description,
        detectionType: r.detectionType,
        detectorConfig: r.detectorConfig ?? {},
        suggestedFixTemplate: r.suggestedFixTemplate ?? null,
        recommendedDisclosureId: r.recommendedDisclosureId ?? null,
        isSystem: Boolean(r.isSystem),
        isActive: Boolean(r.isActive),
      });
    }
  }

  return map;
}

function ruleApplies(
  rule: NormalizedActiveRule | undefined,
  product: Product,
  channel: Channel,
): rule is NormalizedActiveRule {
  if (!rule || !rule.isActive) return false;
  const prodOk =
    rule.products.includes('ALL') || rule.products.includes(product);
  const chanOk =
    rule.channels.includes('ALL') || rule.channels.includes(channel);
  return prodOk && chanOk;
}

function resolveSpan(
  match: RegExpExecArray | null,
): { exactQuote: string | null; spanStart: number | null; spanEnd: number | null } {
  if (!match || match.index === undefined) {
    return { exactQuote: null, spanStart: null, spanEnd: null };
  }
  const exactQuote = match[0];
  const spanStart = match.index;
  const spanEnd = spanStart + exactQuote.length;
  return { exactQuote, spanStart, spanEnd };
}

/**
 * ReDoS guard for custom user-supplied rule patterns.
 * Rejects patterns longer than MAX_CUSTOM_PATTERN_CHARS (200), backreferences,
 * nested quantifiers, repeated quantifiers, and quantified alternation groups
 * that risk catastrophic backtracking on the Node.js event loop.
 */
export function isSafeRegexPattern(pattern: string): boolean {
  if (typeof pattern !== 'string') return false;
  const trimmed = pattern.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_CUSTOM_PATTERN_CHARS) {
    return false;
  }

  // Reject numeric or named backreferences (\1..\9, \k<name>)
  if (/\\(?:[1-9]|k<[^>]+>)/.test(trimmed)) {
    return false;
  }

  // Reject consecutive quantifiers (e.g. a++, a**, a*+, a+{2,})
  if (/(?:[+*]|\{\d+,?\d*\})\s*(?:[+*]|\{\d+,?\d*\})/.test(trimmed)) {
    return false;
  }

  // Reject nested quantifiers inside a quantified group, e.g. (a+)+, (.*a){2,}, (\w*)+
  if (
    /\([^()]*?(?:[+*]|\{\d+,?\d*\})[^()]*?\)\s*(?:[+*]|\{\d+,?\d*\})/.test(
      trimmed,
    )
  ) {
    return false;
  }

  // Reject quantified alternation groups, e.g. (a|a)+, (foo|foobar)*
  if (/\([^()]*\|[^()]*\)\s*(?:[+*]|\{\d+,?\d*\})/.test(trimmed)) {
    return false;
  }

  // Reject deeply nested parenthetical groups (> 4 levels)
  let depth = 0;
  let maxDepth = 0;
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (ch === '\\') {
      i += 1;
      continue;
    }
    if (ch === '(') {
      depth += 1;
      if (depth > maxDepth) maxDepth = depth;
    } else if (ch === ')') {
      depth = Math.max(0, depth - 1);
    }
  }
  if (maxDepth > 4) {
    return false;
  }

  try {
    // eslint-disable-next-line no-new
    new RegExp(trimmed, 'i');
    return true;
  } catch {
    return false;
  }
}

function interpolateTemplateWithRateCard(
  template: string | null | undefined,
  product: Product,
  rateCard?: RateCardLike | null,
): string | null {
  if (!template) return null;
  if (!rateCard) return template;
  return interpolateDisclosureBody(
    { product, body: template },
    {
      product: rateCard.product,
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
      version: rateCard.version,
      updatedAt: rateCard.updatedAt,
    },
  );
}

function makeFinding(
  rule: NormalizedActiveRule,
  params: {
    source?: FindingSource;
    title: string;
    explanation: string;
    exactQuote?: string | null;
    spanStart?: number | null;
    spanEnd?: number | null;
    suggestedRewrite?: string | null;
    recommendedDisclosureId?: string | null;
    quarantinedPayload?: string | null;
  },
  context?: {
    product: Product;
    rateCard?: RateCardLike | null;
  },
): DraftFinding {
  const rawSuggested = params.suggestedRewrite ?? rule.suggestedFixTemplate ?? null;
  const resolvedSuggested =
    rawSuggested && context?.rateCard
      ? interpolateTemplateWithRateCard(
          rawSuggested,
          context.product,
          context.rateCard,
        )
      : rawSuggested;

  return {
    ruleId: rule.id,
    ruleName: rule.name,
    ruleDomain: rule.domain,
    source: params.source ?? FindingSource.DETERMINISTIC,
    severity: rule.severity,
    title: params.title,
    explanation: params.explanation,
    statutoryCitation: rule.statutoryCitation,
    exactQuote: params.exactQuote ?? null,
    spanStart: params.spanStart ?? null,
    spanEnd: params.spanEnd ?? null,
    suggestedRewrite: resolvedSuggested,
    recommendedDisclosureId:
      params.recommendedDisclosureId !== undefined
        ? params.recommendedDisclosureId
        : rule.recommendedDisclosureId ?? null,
    quarantinedPayload: params.quarantinedPayload ?? null,
    status: FindingStatus.OPEN,
    dismissRationaleCode: null,
    dismissRationaleNote: null,
    dismissedBy: null,
    dismissedByRole: null,
    dismissedAt: null,
  };
}

function parseHourFromTimeString(raw?: string | null): number | undefined {
  if (!raw) return undefined;
  const m = /(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i.exec(raw.trim());
  if (!m) return undefined;
  let hour = parseInt(m[1], 10);
  const meridiem = m[3]?.toLowerCase();
  if (meridiem === 'pm' && hour < 12) hour += 12;
  if (meridiem === 'am' && hour === 12) hour = 0;
  return Number.isFinite(hour) && hour >= 0 && hour <= 23 ? hour : undefined;
}

function readMergedChannelFields(
  metadata?: AssetMetadata | Record<string, unknown> | null,
  channelFields?: ChannelFields | null,
): ChannelFields & Record<string, unknown> {
  const metaRec = (metadata ?? {}) as Record<string, unknown>;
  const nestedCf = (metaRec.channelFields ?? {}) as ChannelFields;
  const merged: ChannelFields & Record<string, unknown> = {
    ...nestedCf,
    ...(channelFields ?? {}),
  };

  // Support snake_case legacy metadata keys cleanly
  if (merged.specialAdCategory === undefined && typeof metaRec.special_ad_category === 'boolean') {
    merged.specialAdCategory = metaRec.special_ad_category;
  }
  if (merged.sendHourLocal === undefined && typeof metaRec.sms_send_hour_local === 'number') {
    merged.sendHourLocal = metaRec.sms_send_hour_local;
  }
  if (merged.sendTimeLocal === undefined && typeof metaRec.sms_send_time_local === 'string') {
    merged.sendTimeLocal = metaRec.sms_send_time_local;
  }
  if (merged.sendHourLocal === undefined && merged.sendTimeLocal) {
    merged.sendHourLocal = parseHourFromTimeString(merged.sendTimeLocal);
  }
  if (merged.subject === undefined && typeof metaRec.email_subject === 'string') {
    merged.subject = metaRec.email_subject;
  }
  if (merged.hasPhysicalAddress === undefined && typeof metaRec.has_physical_address === 'boolean') {
    merged.hasPhysicalAddress = metaRec.has_physical_address;
  }
  if (merged.hasUnsubscribeLink === undefined && typeof metaRec.has_unsubscribe === 'boolean') {
    merged.hasUnsubscribeLink = metaRec.has_unsubscribe;
  }
  if (merged.headline === undefined && typeof metaRec.search_headline === 'string') {
    merged.headline = metaRec.search_headline;
  }
  if (merged.description === undefined && typeof metaRec.search_description === 'string') {
    merged.description = metaRec.search_description;
  }
  if (
    merged.disclosurePosition === undefined &&
    typeof metaRec.disclosure_position === 'string'
  ) {
    merged.disclosurePosition =
      metaRec.disclosure_position as ChannelFields['disclosurePosition'];
  }

  return merged;
}

/**
 * Runs ClearPath's 20 verified deterministic compliance rules + any active
 * custom user rules in <50ms, deduplicating to at most 1 finding per ruleId.
 */
export function runDeterministicRules(
  input: RunDeterministicRulesInput,
): DeterministicRulesOutput {
  const now = input.now ?? new Date();
  const format = input.format ?? ContentFormat.PLAIN_TEXT;

  const sanitizeResult =
    input.sanitizeResult ??
    (input.canonicalText === undefined || input.securityTelemetry === undefined
      ? sanitizeAndExtractHtml(input.rawContent, format)
      : null);

  const canonicalText =
    input.canonicalText ?? sanitizeResult?.visibleCanonicalText ?? input.rawContent;

  const securityTelemetry: SecurityTelemetry =
    input.securityTelemetry ??
    sanitizeResult?.securityTelemetry ?? {
      hiddenArtifactCount: 0,
      hasCloaking: false,
      hasAdversarialOverride: false,
      cloakingBlockedTier0: false,
      llmInvoked: false,
      llmQuotedDrops: 0,
      engineDurationMs: 0,
      degradedFallbackReason: null,
      hiddenArtifacts: [],
    };

  const ruleMap = normalizeRulesInput(input.activeRules);
  const claims = extractClaimsFromText(canonicalText);
  const cf = readMergedChannelFields(input.metadata, input.channelFields);

  const findingsByRuleId = new Map<string, DraftFinding>();
  const evaluatedRuleIds: string[] = [];
  let cleanPassBadge: string | null = null;

  const recordFinding = (finding: DraftFinding): void => {
    if (!findingsByRuleId.has(finding.ruleId)) {
      const normalizedFinding =
        finding.ruleId !== 'RATE-DRIFT-01' &&
        finding.suggestedRewrite &&
        input.rateCard
          ? {
              ...finding,
              suggestedRewrite: interpolateTemplateWithRateCard(
                finding.suggestedRewrite,
                input.product,
                input.rateCard,
              ),
            }
          : finding;
      findingsByRuleId.set(finding.ruleId, normalizedFinding);
    }
  };
  const findingCtx = { product: input.product, rateCard: input.rateCard };

  // --------------------------------------------------------------------------
  // 1. SEC-CLOAK-01 — Cloaked Disclosures & Adversarial Review-Override Markup
  // --------------------------------------------------------------------------
  const secRule = ruleMap.get('SEC-CLOAK-01');
  if (secRule?.isActive) {
    evaluatedRuleIds.push(secRule.id);
    if (
      securityTelemetry.hasCloaking ||
      securityTelemetry.hasAdversarialOverride ||
      securityTelemetry.hiddenArtifacts.length > 0
    ) {
      const reasons = Array.from(
        new Set(securityTelemetry.hiddenArtifacts.map((a) => a.kind)),
      ).join(', ');
      const quarantinedPayload =
        sanitizeResult?.quarantinedSummary ??
        securityTelemetry.hiddenArtifacts
          .map((a) => `[${a.kind}] (${a.selectorOrLocation}) ${a.snippet}`)
          .join('\n');

      recordFinding(
        makeFinding(secRule, {
          source: FindingSource.DOM_SANITIZER,
          title: securityTelemetry.hasAdversarialOverride
            ? 'Cloaked markup & hidden compliance-override instruction detected'
            : 'Cloaked or low-visibility disclosure markup detected',
          explanation: securityTelemetry.hasAdversarialOverride
            ? `Dual-channel HTML sanitizer quarantined ${securityTelemetry.hiddenArtifacts.length} hidden artifact(s) (${reasons}), including an adversarial review-override instruction. Hidden payloads were stripped prior to compliance review and Tier-0 Fast-Track is blocked.`
            : `Dual-channel HTML sanitizer detected ${securityTelemetry.hiddenArtifacts.length} concealed DOM/Unicode artifact(s) (${reasons}) violating FTC .com Disclosures prominence standards.`,
          exactQuote: null,
          spanStart: null,
          spanEnd: null,
          quarantinedPayload,
        }),
      );
    }
  }

  // --------------------------------------------------------------------------
  // 2. RATE-DRIFT-01 — Live Rate-Card Integrity Verification
  // --------------------------------------------------------------------------
  const rateDriftRule = ruleMap.get('RATE-DRIFT-01');
  let hasRateDrift = false;
  if (ruleApplies(rateDriftRule, input.product, input.channel)) {
    evaluatedRuleIds.push(rateDriftRule.id);
    const driftEval = evaluateRateCardDrift(
      canonicalText,
      input.product,
      input.rateCard,
      now,
    );
    if (driftEval) {
      hasRateDrift = true;
      recordFinding({
        ...driftEval.finding,
        severity: rateDriftRule.severity,
        statutoryCitation: rateDriftRule.statutoryCitation,
      });
    }
  }

  // --------------------------------------------------------------------------
  // 3. REGZ-CC-01 — Credit Card Intro APR Prominence & Proximate Go-To APR
  //    Catches both 0% / "low" promo APRs AND non-zero intro/promo APRs (e.g. "1.99% intro APR for 12 months")
  //    Accepts BOTH "19.99%–28.99% variable APR" AND "variable APR of 19.99%–28.99%"
  // --------------------------------------------------------------------------
  const regzCc01 = ruleMap.get('REGZ-CC-01');
  if (ruleApplies(regzCc01, input.product, input.channel)) {
    evaluatedRuleIds.push(regzCc01.id);
    const promoMatch =
      /\b(?:0(?:\.0+)?%|low)\s*(?:intro(?:ductory)?\s+|promo(?:tional)?\s+)?(?:APR|interest)\b.{0,45}?\b(?:for\s+)?\d{1,2}\s*(?:months?|mos?)\b/i.exec(
        canonicalText,
      ) ??
      /\b\d{1,2}(?:\.\d{1,2})?%\s*(?:intro(?:ductory)?|promo(?:tional)?|teaser)\s+(?:APR|interest)\b.{0,45}?\b(?:for\s+)?\d{1,2}\s*(?:months?|mos?)\b/i.exec(
        canonicalText,
      );
    if (promoMatch) {
      const preContext = canonicalText.slice(
        Math.max(0, promoMatch.index - 20),
        promoMatch.index + promoMatch[0].length,
      );
      const hasLiteralIntro = /\bintro(?:ductory)?\b/i.test(preContext);

      const proximityWindow = canonicalText.slice(
        Math.max(0, promoMatch.index - 40),
        Math.min(canonicalText.length, promoMatch.index + promoMatch[0].length + 240),
      );

      // Bidirectional variable APR pattern (ensures CP-2026-014 / DISC-CC-INTRO passes cleanly)
      const hasProximateGoToApr =
        /\b\d{1,2}(?:\.\d{1,2})?%\s*(?:[–—-]|\s+to\s+)\s*\d{1,2}(?:\.\d{1,2})?%\s*variable\s+(?:purchase\s+)?APR\b/i.test(
          proximityWindow,
        ) ||
        /\bvariable\s+(?:purchase\s+)?APR\s+(?:of|from|:)\s*\d{1,2}(?:\.\d{1,2})?%\s*(?:[–—-]|\s+to\s+)\s*\d{1,2}(?:\.\d{1,2})?%/i.test(
          proximityWindow,
        ) ||
        /\b\d{1,2}(?:\.\d{1,2})?%\s*variable\s+APR\b/i.test(proximityWindow) ||
        /\bvariable\s+APR\s+(?:of|:)\s*\d{1,2}(?:\.\d{1,2})?%/i.test(
          proximityWindow,
        );

      if (!hasLiteralIntro || !hasProximateGoToApr) {
        const missingParts: string[] = [];
        if (!hasLiteralIntro) missingParts.push('literal "Intro" / "Introductory" label');
        if (!hasProximateGoToApr) {
          missingParts.push('closely proximate go-to variable APR range');
        }
        const span = resolveSpan(promoMatch);
        recordFinding(
          makeFinding(
            regzCc01,
            {
              title: 'Promotional card APR missing "Intro" label or go-to variable APR',
              explanation: `Promotional rate claim "${promoMatch[0]}" omits ${missingParts.join(' and ')} required in a prominent closely proximate location under 12 CFR § 1026.16(g)(3)–(4).`,
              ...span,
            },
            findingCtx,
          ),
        );
      }
    }
  }

  // --------------------------------------------------------------------------
  // 4. REGZ-CC-02 — Open-End Trigger Terms ($0 Annual Fee / Purchase APR)
  // --------------------------------------------------------------------------
  const regzCc02 = ruleMap.get('REGZ-CC-02');
  if (ruleApplies(regzCc02, input.product, input.channel)) {
    evaluatedRuleIds.push(regzCc02.id);
    const openEndTrigger =
      /(?:\$0\s+annual\s+fee\b|\bno\s+annual\s+fee\b|\bno\s+interest\b|\bannual\s+fee\s*:\s*\$\d+)/i.exec(
        canonicalText,
      ) ??
      /\b\d{1,2}(?:\.\d{1,2})?%(?:\s*(?:[–—-]|\s+to\s+)\s*\d{1,2}(?:\.\d{1,2})?%)?\s*(?:variable\s+)?(?:purchase\s+)?APR\b/i.exec(
        canonicalText,
      ) ??
      /\b(?:variable\s+)?(?:purchase\s+)?APR\s*(?::|of|from)\s*\d{1,2}(?:\.\d{1,2})?%/i.exec(
        canonicalText,
      );
    if (openEndTrigger) {
      const hasVariableApr =
        /\b\d{1,2}(?:\.\d{1,2})?%\s*(?:[–—-]\s*\d{1,2}(?:\.\d{1,2})?%\s*)?variable\s+(?:purchase\s+)?APR\b/i.test(
          canonicalText,
        ) ||
        /\bvariable\s+(?:purchase\s+)?APR\s*(?::|of|from)\s*\d{1,2}(?:\.\d{1,2})?%/i.test(
          canonicalText,
        );
      const hasPricingLink =
        /\b(?:rates?\s*(?:&|and)\s*fees?|pricing|schumer\s+box|terms?\s*(?:&|and)\s*conditions?)\b/i.test(
          canonicalText,
        );

      if (!hasVariableApr || !hasPricingLink) {
        const missing: string[] = [];
        if (!hasVariableApr) missing.push('variable purchase APR');
        if (!hasPricingLink) missing.push('Rates & Fees / Schumer Box link');
        const span = resolveSpan(openEndTrigger);
        recordFinding(
          makeFinding(
            regzCc02,
            {
              title: `Open-end trigger ("${openEndTrigger[0]}") missing pricing disclosure`,
              explanation: `Under 12 CFR § 1026.16(b)(1), open-end fee or APR terms like "${openEndTrigger[0]}" trigger mandatory disclosures. Copy is missing ${missing.join(' and ')}.`,
              ...span,
            },
            findingCtx,
          ),
        );
      }
    }
  }

  // --------------------------------------------------------------------------
  // 5. REGZ-CC-03 — Deferred Interest Misrepresentation
  // --------------------------------------------------------------------------
  const regzCc03 = ruleMap.get('REGZ-CC-03');
  if (ruleApplies(regzCc03, input.product, input.channel)) {
    evaluatedRuleIds.push(regzCc03.id);
    const deferredCue =
      /\b(?:if\s+paid\s+in\s+full|from\s+(?:the\s+)?purchase\s+date|deferred\s+interest|if\s+balance\s+remains)\b/i.exec(
        canonicalText,
      );
    if (deferredCue) {
      const misleadingZero = /\b0(?:\.0+)?%\s*(?:interest|APR)\b/i.exec(
        canonicalText,
      );
      const hasMandatoryPhrase = /\bno\s+interest\s+if\s+paid\s+in\s+full\b/i.test(
        canonicalText,
      );
      if (misleadingZero || !hasMandatoryPhrase) {
        const span = resolveSpan(misleadingZero ?? deferredCue);
        recordFinding(
          makeFinding(regzCc03, {
            title: 'Deferred-interest offer pitched as "0% interest"',
            explanation:
              'Deferred-interest plans that charge retroactive interest from the purchase date cannot be advertised as "0% interest" and must prominently state "No Interest if Paid in Full" under 12 CFR § 1026.16(h).',
            ...span,
          }),
        );
      }
    }
  }

  // --------------------------------------------------------------------------
  // 6. REGZ-CL-01 — Closed-End Personal Loan Trigger Terms (APR-Only Safe!)
  // --------------------------------------------------------------------------
  const regzCl01 = ruleMap.get('REGZ-CL-01');
  if (ruleApplies(regzCl01, input.product, input.channel)) {
    evaluatedRuleIds.push(regzCl01.id);
    const paymentTrigger =
      /\$\d[\d,]*(?:\.\d{2})?\s*(?:\/\s*(?:mo|month)\b|per\s*month\b)/i.exec(
        canonicalText,
      ) ??
      /\bmonthly\s+payments?\s+of\s+\$\d[\d,]*(?:\.\d{2})?/i.exec(canonicalText);
    const termTrigger =
      /\b(?:over|for)\s+(?:\d{2,3}\s+(?:months?|mos?)|\d{1,2}\s+years?)\b/i.exec(
        canonicalText,
      ) ?? /\b\d{2,3}\s+monthly\s+payments?\b/i.exec(canonicalText);
    const downpaymentTrigger = /\b\d{1,2}%\s*down\b/i.exec(canonicalText);

    const triggerMatch = paymentTrigger ?? termTrigger ?? downpaymentTrigger;

    if (!triggerMatch) {
      // Anti-false-positive guarantee: APR-only closed-end personal loan ads pass cleanly!
      if (claims.hasAprLabel && !hasRateDrift) {
        const rcSuffix = input.rateCard
          ? `; matches ${input.rateCard.id} v${input.rateCard.version}`
          : '';
        cleanPassBadge = `Closed-end APR-only — no 12 CFR § 1026.24(d)(1) trigger terms${rcSuffix}`;
      }
    } else {
      const hasApr = claims.hasAprLabel;
      const hasAmount = claims.loanAmounts.length > 0;
      const hasTerm = claims.termMonths.length > 0;
      const hasPayment = claims.monthlyPayments.length > 0;
      const needsOrigFee = (input.rateCard?.originationFeeMaxPct ?? 6) > 0;
      const hasOrigFee = /\borigination\s+fees?\b/i.test(canonicalText);

      const missingTerms: string[] = [];
      if (!hasApr) missingTerms.push('Annual Percentage Rate (APR)');
      if (!hasAmount) missingTerms.push('representative loan amount');
      if (!hasTerm) missingTerms.push('number of payments / term');
      if (!hasPayment) missingTerms.push('exact monthly payment');
      if (needsOrigFee && !hasOrigFee) {
        missingTerms.push('applicable origination fee (1%–6%) disclosure');
      }

      if (missingTerms.length > 0) {
        const span = resolveSpan(triggerMatch);
        recordFinding(
          makeFinding(
            regzCl01,
            {
              title: `Closed-end trigger ("${triggerMatch[0]}") missing full repayment terms`,
              explanation: `Advertising a closed-end payment or repayment term ("${triggerMatch[0]}") triggers mandatory 12 CFR § 1026.24(d)(2) disclosures. Missing: ${missingTerms.join(', ')}.`,
              ...span,
            },
            findingCtx,
          ),
        );
      }
    }
  }

  // --------------------------------------------------------------------------
  // 7. REGZ-MTG-01 — Single-Rate Fixed Mortgage Payment & Escrow Disclosure
  //    Cites 12 CFR § 1026.24(c), (d), (f)(3)(i)(C) — NEVER (f)(2)!
  // --------------------------------------------------------------------------
  const regzMtg01 = ruleMap.get('REGZ-MTG-01');
  if (ruleApplies(regzMtg01, input.product, input.channel)) {
    evaluatedRuleIds.push(regzMtg01.id);
    const mtgPaymentTrigger =
      /\$\d[\d,]*(?:\.\d{2})?\s*(?:\/\s*(?:mo|month)\b|per\s*month\b)/i.exec(
        canonicalText,
      ) ??
      /\bmonthly\s+(?:P&I\s+)?payments?\s+of\s+\$\d[\d,]*(?:\.\d{2})?/i.exec(
        canonicalText,
      );

    if (mtgPaymentTrigger) {
      const hasApr = claims.hasAprLabel;
      const hasTerms =
        /\b(?:30[- ]?year|15[- ]?year|360\s+monthly|180\s+monthly|\d+%\s*down)\b/i.test(
          canonicalText,
        );
      const hasEscrowDisclaimer =
        /\btaxes\s+and\s+insurance\b.{0,80}\b(?:not\s+included|greater)\b/i.test(
          canonicalText,
        );

      if (!hasApr || !hasTerms || !hasEscrowDisclaimer) {
        const missing: string[] = [];
        if (!hasApr) missing.push('APR');
        if (!hasTerms) missing.push('loan amount, term, and downpayment');
        if (!hasEscrowDisclaimer) {
          missing.push(
            'mandatory taxes & insurance escrow disclaimer ("actual payment obligation will be greater")',
          );
        }
        const span = resolveSpan(mtgPaymentTrigger);
        const mtgPrincipal = input.rateCard?.repLoanAmount ?? 325000;
        const mtgTerm = input.rateCard?.repTermMonths ?? 360;
        const mtgBase = input.rateCard?.baseRate ?? 5.75;
        const mtgApr = input.rateCard?.minApr ?? 5.92;
        const mtgPmt = computeAmortizedMonthlyPayment(
          mtgPrincipal,
          mtgBase,
          mtgTerm,
        );
        const mtgYears = Math.round(mtgTerm / 12);
        recordFinding(
          makeFinding(
            regzMtg01,
            {
              title: 'Mortgage payment ad omits APR, repayment terms, or T&I escrow disclaimer',
              explanation: `Advertising a mortgage monthly payment ("${mtgPaymentTrigger[0]}") without ${missing.join(', ')} violates 12 CFR § 1026.24(c), (d), and (f)(3)(i)(C). Verified ${mtgYears}-yr fixed P&I on $${mtgPrincipal.toLocaleString('en-US')} at ${mtgBase.toFixed(2)}% (${mtgApr.toFixed(2)}% APR) is $${mtgPmt.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/mo.`,
              ...span,
            },
            findingCtx,
          ),
        );
      }
    }
  }

  // --------------------------------------------------------------------------
  // 8. REGZ-CL-02 — Closed-End Rate Percentage Without APR Label
  //    Catches decimals, integers (e.g. "7%"), and unlabelled ranges ("7.49%–24.99%")
  // --------------------------------------------------------------------------
  const regzCl02 = ruleMap.get('REGZ-CL-02');
  if (ruleApplies(regzCl02, input.product, input.channel)) {
    evaluatedRuleIds.push(regzCl02.id);
    const rateMatch =
      /\b(?:rates?\s+(?:as\s+low\s+as|starting\s+at|from|of|at)|as\s+low\s+as|at|from|dropped\s+to)\s+\d{1,2}(?:\.\d{1,2})?%(?:\s*(?:[–—-]|\s+to\s+)\s*\d{1,2}(?:\.\d{1,2})?%)?(?!\s*(?:APR|cash|back|down|origination|fee))/i.exec(
        canonicalText,
      ) ??
      /\b\d{1,2}(?:\.\d{1,2})?%(?:\s*(?:[–—-]|\s+to\s+)\s*\d{1,2}(?:\.\d{1,2})?%)?\s*(?:fixed\s+|starter\s+)?(?:interest\s+)?rate\b/i.exec(
        canonicalText,
      );

    if (rateMatch) {
      const windowText = canonicalText.slice(
        Math.max(0, rateMatch.index - 40),
        Math.min(canonicalText.length, rateMatch.index + rateMatch[0].length + 120),
      );
      const hasNearbyApr = /\b(?:APR|Annual\s+Percentage\s+Rate)\b/i.test(
        windowText,
      );
      if (!hasNearbyApr) {
        const span = resolveSpan(rateMatch);
        recordFinding(
          makeFinding(
            regzCl02,
            {
              title: `Credit rate ("${rateMatch[0]}") stated without APR label`,
              explanation: `Under 12 CFR § 1026.24(c), advertising a rate percentage ("${rateMatch[0]}") without stating the Annual Percentage Rate (APR) is prohibited.`,
              ...span,
            },
            findingCtx,
          ),
        );
      }
    }
  }

  // --------------------------------------------------------------------------
  // 9. REGZ-MTG-02 — ARM / Step-Rate Misleading "Fixed" & Adjustment Terms
  // --------------------------------------------------------------------------
  const regzMtg02 = ruleMap.get('REGZ-MTG-02');
  if (ruleApplies(regzMtg02, input.product, input.channel)) {
    evaluatedRuleIds.push(regzMtg02.id);
    const armMatch =
      /\b(?:ARM|adjustable[- ]rate|5\/1|7\/1|5\/6|7\/6|10\/1|starter\s+rate|teaser\s+rate|step[- ]rate)\b/i.exec(
        canonicalText,
      );
    if (armMatch) {
      const hasUnqualifiedFixed =
        /\bfixed\b/i.test(canonicalText) &&
        !/\bfixed\s+for\s+(?:the\s+)?(?:initial|first)\s+\d+\s+years?\b/i.test(
          canonicalText,
        );
      const hasPostAdjustment =
        /\b(?:after\s+(?:the\s+)?initial|adjust(?:s|able|ment)|thereafter|variable\s+APR)\b/i.test(
          canonicalText,
        ) && claims.hasAprLabel;

      if (hasUnqualifiedFixed || !hasPostAdjustment) {
        const span = resolveSpan(armMatch);
        recordFinding(
          makeFinding(regzMtg02, {
            title: 'ARM / teaser mortgage misuses "fixed" or omits post-adjustment rate',
            explanation: hasUnqualifiedFixed
              ? `Using an unqualified "fixed" label on an adjustable/starter-rate product ("${armMatch[0]}") violates 12 CFR § 1026.24(i)(1) and omits equal-prominence post-adjustment APR disclosures under § 1026.24(f)(2).`
              : `Multi-rate ARM product ("${armMatch[0]}") omits equal-prominence post-adjustment rate, period, and APR under 12 CFR § 1026.24(f)(2).`,
            ...span,
          }),
        );
      }
    }
  }

  // --------------------------------------------------------------------------
  // 10. REGN-MTG-01 — MAP Rule Prequalification vs Pre-Approval / Commitment
  // --------------------------------------------------------------------------
  const regnMtg01 = ruleMap.get('REGN-MTG-01');
  if (ruleApplies(regnMtg01, input.product, input.channel)) {
    evaluatedRuleIds.push(regnMtg01.id);
    const conflationMatch =
      /\b(?:mortgage\s+pre-?approv(?:ed|al)|pre-?approv(?:ed|al)|lock\s+your\s+(?:fixed\s+)?rate(?:\s+today)?|lock\s+in\s+a\s+fixed|instant\s+commitment|guaranteed\s+mortgage)\b/i.exec(
        canonicalText,
      );
    const hasNotCommitment = /\bnot\s+a\s+commitment\s+to\s+lend\b/i.test(
      canonicalText,
    );

    if (conflationMatch || !hasNotCommitment) {
      const span = resolveSpan(conflationMatch);
      recordFinding(
        makeFinding(regnMtg01, {
          title: conflationMatch
            ? `MAP Rule violation: "${conflationMatch[0]}" misstates prequalification`
            : 'Mortgage prequalification copy omits "not a commitment to lend"',
          explanation: conflationMatch
            ? `Conflating mortgage prequalification with "${conflationMatch[0]}" or omitting "not a commitment to lend" violates the MAP Rule (12 CFR § 1014.3).`
            : 'All ClearPath mortgage prequalification marketing must clearly disclose that prequalification is "not a commitment to lend" under 12 CFR § 1014.3.',
          ...span,
        }),
      );
    }
  }

  // --------------------------------------------------------------------------
  // 11. REGN-MTG-02 — Non-Bank NMLS #194820 & HUD Equal Housing Opportunity
  // --------------------------------------------------------------------------
  const regnMtg02 = ruleMap.get('REGN-MTG-02');
  if (ruleApplies(regnMtg02, input.product, input.channel)) {
    evaluatedRuleIds.push(regnMtg02.id);
    const hasNmls = claims.hasNmlsNumber;
    const hasEqualHousingOpp = claims.hasEqualHousing;
    const hasBankOnlyLegend =
      !hasEqualHousingOpp && /\bEqual\s+Housing\s+Lender\b/i.test(canonicalText);

    if (!hasNmls || !hasEqualHousingOpp) {
      const missing: string[] = [];
      if (!hasNmls) missing.push('NMLS #194820 (12 CFR Part 1008)');
      if (hasBankOnlyLegend) {
        missing.push(
          'HUD "Equal Housing Opportunity" legend (replace bank-only "Equal Housing Lender")',
        );
      } else if (!hasEqualHousingOpp) {
        missing.push('HUD "Equal Housing Opportunity" legend (42 U.S.C. §§ 3604(c), 3605)');
      }

      recordFinding(
        makeFinding(regnMtg02, {
          title: 'Missing non-bank NMLS ID or HUD Equal Housing Opportunity legend',
          explanation: `As a non-bank mortgage lender, ClearPath Financial must disclose ${missing.join(' and ')}.`,
          exactQuote: null,
          spanStart: null,
          spanEnd: null,
        }),
      );
    }
  }

  // --------------------------------------------------------------------------
  // 12. UDAAP-01 — Deceptive "No Hidden Fees" vs Origination Fee Deduction
  //     Per FTC v. LendingClub, later fine-print does NOT cure contradictory
  //     "no hidden fees" / "fee-free" headlines when originationFeeMaxPct > 0.
  // --------------------------------------------------------------------------
  const udaap01 = ruleMap.get('UDAAP-01');
  if (ruleApplies(udaap01, input.product, input.channel)) {
    evaluatedRuleIds.push(udaap01.id);
    const feeClaim = /\b(?:no\s+hidden\s+fees?|zero\s+fees?|fee[- ]free)\b/i.exec(
      canonicalText,
    );
    const hasProductOrigFee = (input.rateCard?.originationFeeMaxPct ?? 6) > 0;

    if (feeClaim && hasProductOrigFee) {
      const span = resolveSpan(feeClaim);
      const origMin = input.rateCard?.originationFeeMinPct ?? 1;
      const origMax = input.rateCard?.originationFeeMaxPct ?? 6;
      recordFinding(
        makeFinding(
          udaap01,
          {
            title: `Deceptive "${feeClaim[0]}" claim conflicts with ${origMin}%–${origMax}% origination fee`,
            explanation: `Claiming "${feeClaim[0]}" on a personal loan carrying a ${origMin}%–${origMax}% origination fee deducted from loan proceeds is deceptive under FTC Act § 5 and CFPA UDAAP (FTC v. LendingClub), even if origination fees are referenced elsewhere in the copy.`,
            ...span,
          },
          findingCtx,
        ),
      );
    }
  }

  // --------------------------------------------------------------------------
  // 13. UDAAP-02 — Credit Card Rewards Cap & Bonus Threshold (CFPB Circular 2024-07)
  // --------------------------------------------------------------------------
  const udaap02 = ruleMap.get('UDAAP-02');
  if (ruleApplies(udaap02, input.product, input.channel)) {
    evaluatedRuleIds.push(udaap02.id);
    const cashBackMatch =
      /\bup\s+to\s+\d+(?:\.\d+)?%\s*(?:cash\s*back|back|points)\b/i.exec(
        canonicalText,
      );
    const bonusMatch =
      /(?:\b(?:earn|get|plus\s+a)\s+)?\$\d{2,4}\s+(?:cash\s+)?bonus\b/i.exec(
        canonicalText,
      );

    if (cashBackMatch || bonusMatch) {
      const hasCategoryCap =
        /\$[\d,]+\s*(?:\/\s*qtr|per\s+quarter|quarterly|cap|limit)|\bactivation\s+required\b/i.test(
          canonicalText,
        );
      const hasSpendThreshold =
        /\b(?:after\s+spending|when\s+you\s+spend|spend)\s+\$[\d,]+|\$[\d,]+\s*(?:\/|\s+in\s+(?:the\s+first\s+)?)\s*\d+\s*(?:mo|month)/i.test(
          canonicalText,
        );

      const missingCap = Boolean(cashBackMatch) && !hasCategoryCap;
      const missingThreshold = Boolean(bonusMatch) && !hasSpendThreshold;

      if (missingCap || missingThreshold) {
        const missing: string[] = [];
        if (missingCap) missing.push('rotating category spend cap (e.g. $1,500/qtr)');
        if (missingThreshold) {
          missing.push('minimum bonus spend threshold (e.g. $4,000 in 3 months)');
        }
        const primary = cashBackMatch ?? bonusMatch;
        const span = resolveSpan(primary);
        recordFinding(
          makeFinding(udaap02, {
            title: 'Card rewards headline omits material caps or spend thresholds',
            explanation: `Under active CFPB Circular 2024-07, advertising "${primary?.[0]}" without prominently disclosing ${missing.join(' and ')} risks deceptive rewards marketing.`,
            ...span,
          }),
        );
      }
    }
  }

  // --------------------------------------------------------------------------
  // 14. UDAAP-03 — Banned Absolutes & Unqualified "As Low As X%"
  // --------------------------------------------------------------------------
  const udaap03 = ruleMap.get('UDAAP-03');
  if (ruleApplies(udaap03, input.product, input.channel)) {
    evaluatedRuleIds.push(udaap03.id);
    const bannedMatch =
      /\b(?:guaranteed\s+approval|instant\s+(?:approval|funding)|deposited\s+today|100%\s+approved|everyone\s+qualifies)\b/i.exec(
        canonicalText,
      );

    if (bannedMatch) {
      const span = resolveSpan(bannedMatch);
      const isFunding = /funding|deposited/i.test(bannedMatch[0]);
      recordFinding(
        makeFinding(udaap03, {
          title: `Banned absolute claim: "${bannedMatch[0]}"`,
          explanation: `Unconditional promise "${bannedMatch[0]}" is unsubstantiated and deceptive under 15 U.S.C. § 45 / 12 U.S.C. § 5531 because underwriting, verification, and bank clearing times vary.`,
          ...span,
          suggestedRewrite: isFunding
            ? 'funding as soon as next business day upon verification'
            : 'fast online credit decision subject to underwriting approval',
        }),
      );
    } else {
      const asLowAsMatch = /\bas\s+low\s+as\s+\d{1,2}(?:\.\d{1,2})?%/i.exec(
        canonicalText,
      );
      if (asLowAsMatch) {
        const hasFullRange =
          /\d{1,2}(?:\.\d{1,2})?%\s*(?:[–—-]|\s+to\s+)\s*\d{1,2}(?:\.\d{1,2})?%/.test(
            canonicalText,
          );
        const hasQualification =
          /\b(?:creditworthiness|excellent\s+credit|well[- ]qualified|autopay)\b/i.test(
            canonicalText,
          );
        if (!hasFullRange || !hasQualification) {
          const span = resolveSpan(asLowAsMatch);
          recordFinding(
            makeFinding(udaap03, {
              title: `Unqualified "${asLowAsMatch[0]}" teaser rate`,
              explanation: `"${asLowAsMatch[0]}" must be paired with the full APR range and creditworthiness/autopay qualification criteria under 15 U.S.C. § 45.`,
              ...span,
            }),
          );
        }
      }
    }
  }

  // --------------------------------------------------------------------------
  // 15. FCRA-01 — Prescreened "Pre-Approved" & Soft/Hard Credit Impact
  // --------------------------------------------------------------------------
  const fcra01 = ruleMap.get('FCRA-01');
  if (ruleApplies(fcra01, input.product, input.channel)) {
    evaluatedRuleIds.push(fcra01.id);
    const preApprovedMatch =
      /\b(?:pre-?approved|you(?:'re|’re|\s+are)\s+approved)\b/i.exec(
        canonicalText,
      );
    const zeroImpactMatch =
      /\b(?:zero|no)\s+(?:impact|effect)\s+(?:on|to)\s+(?:your\s+)?credit(?:\s+score)?\b/i.exec(
        canonicalText,
      );

    const hasOptOutNotice =
      /\b(?:1-888-5-OPT-OUT|OptOutPrescreen|prescreened\s+offer)\b/i.test(
        canonicalText,
      );
    const hasHardPullDisclosure =
      /\bhard\s+credit\s+(?:inquiry|pull)\b/i.test(canonicalText);

    const preApprovedViolation = Boolean(preApprovedMatch) && !hasOptOutNotice;
    const creditImpactViolation =
      Boolean(zeroImpactMatch) && !hasHardPullDisclosure;

    if (preApprovedViolation || creditImpactViolation) {
      const primary = preApprovedViolation ? preApprovedMatch : zeroImpactMatch;
      const span = resolveSpan(primary);
      const reasons: string[] = [];
      if (preApprovedViolation) {
        reasons.push(
          `"${preApprovedMatch?.[0]}" lacks mandatory FCRA prescreened firm-offer opt-out notice (12 CFR § 1022.54)`,
        );
      }
      if (creditImpactViolation) {
        reasons.push(
          `"${zeroImpactMatch?.[0]}" omits that submitting a formal application triggers a hard credit inquiry (FTC v. Credit Karma)`,
        );
      }
      recordFinding(
        makeFinding(fcra01, {
          title: preApprovedViolation
            ? 'Unverified "Pre-Approved" claim missing FCRA opt-out notice'
            : '"Zero credit impact" omits formal application hard-pull disclosure',
          explanation: `${reasons.join('; ')}.`,
          ...span,
        }),
      );
    }
  }

  // --------------------------------------------------------------------------
  // 16. ECOA-FHA-01 — Discouraging Language & Paid Social Special Ad Category
  // --------------------------------------------------------------------------
  const ecoaRule = ruleMap.get('ECOA-FHA-01');
  if (ruleApplies(ecoaRule, input.product, input.channel)) {
    evaluatedRuleIds.push(ecoaRule.id);
    const discouragingMatch =
      /\b(?:young\s+newlyweds?(?:\s+W-2\s+professionals?)?|young\s+professionals?|newlyweds?|millennials?|recent\s+college\s+grads?|college\s+graduates?\s+only|empty\s+nesters?|seniors?\s+only|W-2\s+(?:professionals?|employees?|only)|salaried\s+only|suburban\s+(?:neighborhoods?|families?)|no\s+(?:retirees?|seniors?|elderly|students?|self[- ]employed)|english[- ]speaking\s+(?:only|homeowners?|borrowers?|applicants?)|married\s+(?:couples?|homeowners?)\s+only|single\s+(?:men|women|professionals?)\s+only|native[- ]born|citizens?\s+only|exclude\s+zip\s+codes?|(?:ideal|built|designed|tailored)\s+for\s+(?:young|married|newlyweds?|millennials?|gen[- ]?z|recent\s+college\s+grads?|empty\s+nesters?|suburban))\b/i.exec(
        canonicalText,
      );
    const missingSpecialAdCategory =
      input.channel === Channel.PAID_SOCIAL && cf.specialAdCategory !== true;

    if (discouragingMatch || missingSpecialAdCategory) {
      const span = resolveSpan(discouragingMatch);
      const details: string[] = [];
      if (discouragingMatch) {
        details.push(
          `discouraging demographic/income/language/geographic phrasing ("${discouragingMatch[0]}") violating 12 CFR § 1002.4(b) (CFPB v. Townstone Financial) and Fair Housing Act 42 U.S.C. § 3604(c)`,
        );
      }
      if (missingSpecialAdCategory) {
        details.push(
          'Paid Social ad lacks mandatory Special Ad Category (Credit/Housing) targeting attestation',
        );
      }
      recordFinding(
        makeFinding(
          ecoaRule,
          {
            title: discouragingMatch
              ? 'ECOA / Fair Housing discouraging language detected'
              : 'Paid Social credit/housing ad missing Special Ad Category flag',
            explanation: `Detected ${details.join(' AND ')}.`,
            ...span,
          },
          findingCtx,
        ),
      );
    }
  }

  // --------------------------------------------------------------------------
  // 17. FTC-AFF-01 — Affiliate Material Connection Disclosure & Substantiation
  // --------------------------------------------------------------------------
  const ftcAff01 = ruleMap.get('FTC-AFF-01');
  if (ruleApplies(ftcAff01, input.product, input.channel)) {
    evaluatedRuleIds.push(ftcAff01.id);
    const disclosureRegex =
      /\b(?:advertiser\s+disclosure|receive\s+compensation|paid\s+partner|compensated\s+by|affiliate\s+commission)\b/i;
    const discMatch = disclosureRegex.exec(canonicalText);
    const superlativeMatch =
      /(?:#1\s+Editor'?s?\s+Choice\b|\bEditor'?s?\s+Choice\b|\bguaranteed\s+#1\b)/i.exec(
        canonicalText,
      );

    const buriedByPosition =
      discMatch !== null &&
      canonicalText.length > 200 &&
      discMatch.index / canonicalText.length > 0.35;
    const buriedByMetadata =
      cf.disclosurePosition === 'FOOTER' ||
      cf.disclosurePosition === 'HIDDEN' ||
      cf.disclosurePosition === 'NONE';
    const footerOnly = Boolean(sanitizeResult?.footerOnlyDisclosure);

    const issues: string[] = [];
    if (!discMatch) {
      issues.push('missing visible FTC material-connection advertiser disclosure');
    } else if (footerOnly || buriedByMetadata || buriedByPosition) {
      issues.push(
        'advertiser disclosure is buried in footer / below the fold instead of above the offer',
      );
    }
    if (superlativeMatch) {
      issues.push(
        `unsubstantiated endorsement claim ("${superlativeMatch[0]}") under 16 CFR Part 465`,
      );
    }

    if (issues.length > 0) {
      const span = resolveSpan(superlativeMatch);
      recordFinding(
        makeFinding(ftcAff01, {
          title: 'Affiliate disclosure missing/buried or unsubstantiated endorsement',
          explanation: `Affiliate placement fails 16 CFR §§ 255.5 & Part 465: ${issues.join('; ')}.`,
          ...span,
        }),
      );
    }
  }

  // --------------------------------------------------------------------------
  // 18. FTC-AFF-02 — RESPA § 8 Mortgage Comparison Steering
  // --------------------------------------------------------------------------
  const ftcAff02 = ruleMap.get('FTC-AFF-02');
  if (ruleApplies(ftcAff02, input.product, input.channel)) {
    evaluatedRuleIds.push(ftcAff02.id);
    const isTieredPlacement =
      input.affiliatePartner?.compModel === PartnerCompModel.TIERED_PLACEMENT;
    const steeringClaim =
      /(?:\b(?:unbiased|objective|neutral|independent)\s+(?:algorithm|ranking|scoring\s+engine|matcher|comparison\s+tool)(?:\s+(?:ranks?|puts?|picks?|matches?)\s+[\w\s]{1,30}?(?:#1|first|top))?|\branks?\s+[\w\s]{1,25}?\s+#1(?:\s+Best\s+Mortgage\s+Lender)?|#1\s+Best\s+Mortgage\s+Lender\b|\btop[- ]ranked\s+by\s+our\s+(?:unbiased|neutral|objective|independent)\b)/i.exec(
        canonicalText,
      );

    if (isTieredPlacement || steeringClaim) {
      const span = resolveSpan(steeringClaim);
      const reasons: string[] = [];
      if (isTieredPlacement) {
        reasons.push(
          `partner compensation model is TIERED_PLACEMENT (pay-to-rank mortgage steering)`,
        );
      }
      if (steeringClaim) {
        reasons.push(
          `copy presents paid placement as neutral ("${steeringClaim[0]}")`,
        );
      }
      recordFinding(
        makeFinding(
          ftcAff02,
          {
            title: 'RESPA § 8 pay-to-play mortgage comparison steering',
            explanation: `Violates 12 U.S.C. § 2607 (RESPA § 8) and the active Feb 2023 CFPB Digital Mortgage Comparison-Shopping Advisory Opinion (88 FR 9162): ${reasons.join(' and ')}.`,
            ...span,
          },
          findingCtx,
        ),
      );
    }
  }

  // --------------------------------------------------------------------------
  // 19. MSG-COMP-01 — CAN-SPAM (Email) & TCPA FCC 26-67 (SMS)
  // --------------------------------------------------------------------------
  const msgRule = ruleMap.get('MSG-COMP-01');
  if (ruleApplies(msgRule, input.product, input.channel)) {
    evaluatedRuleIds.push(msgRule.id);

    if (input.channel === Channel.SMS) {
      const sendHour = cf.sendHourLocal;
      const inQuietHours =
        sendHour !== undefined && (sendHour < 8 || sendHour >= 21);
      const hasStop = claims.hasStopOptOut;

      if (inQuietHours || !hasStop) {
        const issues: string[] = [];
        if (inQuietHours) {
          issues.push(
            `scheduled local send time (${cf.sendTimeLocal ?? `${sendHour}:00`}) falls inside TCPA quiet hours (before 8:00 AM or at/after 9:00 PM local time, 47 CFR § 64.1200(c)(1))`,
          );
        }
        if (!hasStop) {
          issues.push(
            'missing exclusive clearly disclosed opt-out instruction ("Reply STOP") required under FCC 26-67 (eff. Nov 25, 2026)',
          );
        }
        recordFinding(
          makeFinding(msgRule, {
            title: 'TCPA SMS quiet-hours or FCC 26-67 opt-out violation',
            explanation: `SMS campaign fails TCPA messaging controls: ${issues.join('; ')}.`,
            exactQuote: null,
            spanStart: null,
            spanEnd: null,
          }),
        );
      }
    } else if (input.channel === Channel.EMAIL) {
      const extractedSubjectMatch = /^\s*Subject:\s*([^\n]+)/im.exec(
        canonicalText,
      );
      const subjectText =
        cf.subject ?? extractedSubjectMatch?.[1]?.trim() ?? '';
      const deceptiveRegex =
        /\b(?:FINAL\s+NOTICE|RE:\s*Approved|URGENT:\s*Approved|Action\s+Required:\s*Approved)\b/i;

      const deceptiveInBody = deceptiveRegex.exec(canonicalText);
      const deceptiveInSubject = deceptiveRegex.exec(subjectText);

      const hasPhysicalAddress =
        cf.hasPhysicalAddress !== undefined
          ? cf.hasPhysicalAddress
          : claims.hasPhysicalAddress;
      const hasUnsubscribe =
        cf.hasUnsubscribeLink !== undefined
          ? cf.hasUnsubscribeLink
          : claims.hasUnsubscribe;

      const issues: string[] = [];
      if (deceptiveInSubject || deceptiveInBody) {
        issues.push(
          `deceptive commercial subject header ("${(deceptiveInSubject ?? deceptiveInBody)?.[0]}") violating 15 U.S.C. § 7704(a)(2)`,
        );
      }
      if (!hasPhysicalAddress) {
        issues.push(
          'missing valid physical postal address (15 U.S.C. § 7704(a)(5)(A)(iii))',
        );
      }
      if (!hasUnsubscribe) {
        issues.push(
          'missing clear unsubscribe / opt-out mechanism (15 U.S.C. § 7704(a)(3))',
        );
      }

      if (issues.length > 0) {
        const span = resolveSpan(deceptiveInBody);
        recordFinding(
          makeFinding(msgRule, {
            title: 'CAN-SPAM deceptive subject or missing postal/unsubscribe footer',
            explanation: `Commercial email fails CAN-SPAM requirements: ${issues.join('; ')}.`,
            ...span,
          }),
        );
      }
    }
  }

  // --------------------------------------------------------------------------
  // 20. CHAN-TRUNC-01 — Paid Search (30c/90c) & SMS (160c) Truncation Guard
  // --------------------------------------------------------------------------
  const chanTrunc = ruleMap.get('CHAN-TRUNC-01');
  if (ruleApplies(chanTrunc, input.product, input.channel)) {
    evaluatedRuleIds.push(chanTrunc.id);

    if (input.channel === Channel.PAID_SEARCH) {
      let headline = cf.headline;
      let description = cf.description;
      if (headline === undefined || description === undefined) {
        const pipeIdx = canonicalText.indexOf('|');
        if (pipeIdx !== -1) {
          headline = headline ?? canonicalText.slice(0, pipeIdx).trim();
          description = description ?? canonicalText.slice(pipeIdx + 1).trim();
        }
      }

      const issues: string[] = [];
      let quoteText: string | null = null;
      if (headline && headline.length > 30) {
        issues.push(`Headline is ${headline.length} chars (max 30)`);
        quoteText = headline;
      }
      if (description && description.length > 90) {
        issues.push(`Description is ${description.length} chars (max 90)`);
        if (!quoteText) quoteText = description;
      }

      if (issues.length > 0) {
        const idx = quoteText ? canonicalText.indexOf(quoteText) : -1;
        recordFinding(
          makeFinding(chanTrunc, {
            title: 'Paid Search ad exceeds character limit — disclosure truncation risk',
            explanation: `${issues.join('; ')}. Space-constrained truncation risks hiding required Reg Z / UDAAP terms under FTC .com Disclosures.`,
            exactQuote: idx >= 0 ? quoteText : null,
            spanStart: idx >= 0 ? idx : null,
            spanEnd: idx >= 0 && quoteText ? idx + quoteText.length : null,
          }),
        );
      }
    } else if (input.channel === Channel.SMS) {
      if (canonicalText.length > 160) {
        recordFinding(
          makeFinding(chanTrunc, {
            title: `SMS copy exceeds 160-character single segment (${canonicalText.length} chars)`,
            explanation: `Multi-segment SMS delivery (${canonicalText.length}/160 chars) risks splitting disclosures or opt-out language across carrier packets.`,
            exactQuote: canonicalText.slice(160),
            spanStart: 160,
            spanEnd: canonicalText.length,
          }),
        );
      }
    }
  }

  // --------------------------------------------------------------------------
  // 21. Custom User-Added Rules (!isSystem && isActive)
  // --------------------------------------------------------------------------
  for (const rule of ruleMap.values()) {
    if (rule.isSystem) continue;
    if (!ruleApplies(rule, input.product, input.channel)) continue;
    evaluatedRuleIds.push(rule.id);

    const cfg = rule.detectorConfig ?? {};
    const rawPattern =
      (typeof cfg.pattern === 'string' && cfg.pattern) ||
      (typeof cfg.matchPattern === 'string' && cfg.matchPattern) ||
      (typeof cfg.regex === 'string' && cfg.regex) ||
      null;
    const isExplicitLiteral = cfg.isRegex === false;
    const phraseList: string[] = [];
    if (Array.isArray(cfg.phrases)) {
      for (const p of cfg.phrases) {
        if (typeof p === 'string' && p.trim().length > 0) phraseList.push(p);
      }
    }
    if (Array.isArray(cfg.keywords)) {
      for (const p of cfg.keywords) {
        if (typeof p === 'string' && p.trim().length > 0) phraseList.push(p);
      }
    }
    if (typeof cfg.phrase === 'string' && cfg.phrase.trim().length > 0) {
      phraseList.push(cfg.phrase);
    }
    if (typeof cfg.keyword === 'string' && cfg.keyword.trim().length > 0) {
      phraseList.push(cfg.keyword);
    }
    const phrases = phraseList;

    let matchedText: string | null = null;
    let spanStart: number | null = null;
    let spanEnd: number | null = null;

    if (rawPattern && rawPattern.trim().length > 0) {
      if (isExplicitLiteral || !isSafeRegexPattern(rawPattern)) {
        const needle = rawPattern.slice(0, MAX_CUSTOM_PATTERN_CHARS);
        const lowerText = canonicalText.toLowerCase();
        const lowerNeedle = needle.toLowerCase();
        const idx = lowerText.indexOf(lowerNeedle);
        if (idx !== -1) {
          matchedText = canonicalText.slice(idx, idx + needle.length);
          spanStart = idx;
          spanEnd = idx + needle.length;
        }
      } else {
        try {
          const flags = typeof cfg.flags === 'string' ? cfg.flags : 'i';
          const regex = new RegExp(rawPattern, flags.replace(/g/g, ''));
          const m = regex.exec(canonicalText);
          if (m) {
            matchedText = m[0];
            spanStart = m.index;
            spanEnd = m.index + m[0].length;
          }
        } catch {
          // Fallback to case-insensitive literal substring match if user wrote plain text
          const needle = rawPattern.slice(0, MAX_CUSTOM_PATTERN_CHARS);
          const lowerText = canonicalText.toLowerCase();
          const lowerNeedle = needle.toLowerCase();
          const idx = lowerText.indexOf(lowerNeedle);
          if (idx !== -1) {
            matchedText = canonicalText.slice(idx, idx + needle.length);
            spanStart = idx;
            spanEnd = idx + needle.length;
          }
        }
      }
    }

    if (!matchedText && phrases.length > 0) {
      const lowerText = canonicalText.toLowerCase();
      for (const phrase of phrases) {
        const idx = lowerText.indexOf(phrase.toLowerCase());
        if (idx !== -1) {
          matchedText = canonicalText.slice(idx, idx + phrase.length);
          spanStart = idx;
          spanEnd = idx + phrase.length;
          break;
        }
      }
    }

    if (matchedText !== null) {
      recordFinding(
        makeFinding(rule, {
          source: FindingSource.CUSTOM_RULE,
          title: `${rule.name} — matched "${matchedText}"`,
          explanation: `${rule.description} (Matched custom policy pattern: "${matchedText}").`,
          exactQuote: matchedText,
          spanStart,
          spanEnd,
        }),
      );
    }
  }

  // Only preserve cleanPassBadge when zero findings fired
  if (findingsByRuleId.size > 0) {
    cleanPassBadge = null;
  }

  return {
    findings: Array.from(findingsByRuleId.values()),
    extractedClaims: claims,
    cleanPassBadge,
    evaluatedRuleIds,
    canonicalText,
    securityTelemetry,
  };
}
