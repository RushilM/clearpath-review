import crypto from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import {
  ActorRole,
  AssetStatus,
  AuditEventType,
  Channel,
  DriftStatus,
  DriftType,
  FindingSource,
  FindingStatus,
  Product,
  RiskTier,
  RuleDomain,
  Severity,
} from '@/lib/domain/enums';
import { computeSlaDueAt } from '@/lib/domain/state-machine';
import type {
  ExtractedClaims,
  FindingDTO,
  RateCardCascadeAffectedAsset,
  RateCardCascadePreview,
  RateCardCascadeResult,
  RateCardEntryDTO,
} from '@/lib/domain/types';
import { appendAuditEvent } from '@/lib/db/audit';
import type { AppDb, DbOrTx } from '@/lib/db/client';
import {
  affiliatePartners,
  assetVersions,
  assets,
  driftEvents,
  findings,
  rateCardEntries,
  type NewRateCardEntryRow,
  type RateCardEntryRow,
} from '@/lib/db/schema';
import { computeAmortizedMonthlyPayment } from '@/lib/policy/interpolate-disclosure';
import { computePartnerHealthScore, computeRiskAndRouting } from './scoring';

// ============================================================================
// ClearPath Review — Live Rate-Card Claim Extractor, Drift Diff & Blast Radius
// Powers RATE-DRIFT-01 and the atomic live Rate-Card Blast Radius Cascade.
// ============================================================================

export type DraftFinding = Omit<
  FindingDTO,
  'id' | 'assetVersionId' | 'createdAt'
>;

export interface ExtractedClaimsWithAliases extends ExtractedClaims {
  aprs_pct: number[];
  base_rates_pct: number[];
  monthly_payments_usd: number[];
  term_months: number[];
  orig_fee_pcts: number[];
  annual_fee_usd: number | null;
}

export interface RateCardPatch {
  minApr?: number | null;
  maxApr?: number | null;
  baseRate?: number | null;
  introApr?: number | null;
  introMonths?: number | null;
  originationFeeMinPct?: number | null;
  originationFeeMaxPct?: number | null;
  annualFee?: number | null;
  repLoanAmount?: number | null;
  repTermMonths?: number | null;
  repMonthlyPayment?: number | null;
  repExampleText?: string;
  promoExpiresAt?: string | null;
}

export interface RateCardActor {
  name: string;
  role: ActorRole;
}

interface AprRangeMatch {
  min: number;
  max: number;
  raw: string;
  start: number;
  end: number;
}

interface SingleValueSpan {
  value: number;
  raw: string;
  start: number;
  end: number;
}

const RATE_DRIFT_CITATION =
  '12 CFR § 1026.16(a) / § 1026.24(a) ("Actually Available Terms") & 12 U.S.C. § 5531';

function uniqueNumbers(nums: number[]): number[] {
  const seen = new Set<number>();
  const out: number[] = [];
  for (const n of nums) {
    if (!Number.isFinite(n)) continue;
    const rounded = Number(n.toFixed(4));
    if (!seen.has(rounded)) {
      seen.add(rounded);
      out.push(rounded);
    }
  }
  return out;
}

function isExcludedSecondaryAprContext(text: string, matchIndex: number): boolean {
  const prefix = text.slice(Math.max(0, matchIndex - 32), matchIndex);
  return /\b(?:cash\s+advance|penalty)\s*(?:variable\s+)?(?:APR)?\s*:?\s*$/i.test(
    prefix,
  );
}

function extractAprRangesWithSpans(text: string): AprRangeMatch[] {
  const results: AprRangeMatch[] = [];
  const patterns = [
    // e.g. "7.49%–24.99% APR", "19.99%–28.99% variable APR"
    /\b(\d{1,2}(?:\.\d{1,2})?)\s*%\s*(?:[–—-]|\s+to\s+)\s*(\d{1,2}(?:\.\d{1,2})?)\s*%\s*(?:variable\s+|fixed\s+)?(?:purchase\s+)?APR\b/gi,
    // e.g. "variable APR of 19.99%–28.99%", "Variable Purchase APR: 19.99%–28.99%"
    /\b(?:variable\s+|fixed\s+)?(?:purchase\s+)?APR\s*(?::|of|from)\s*(\d{1,2}(?:\.\d{1,2})?)\s*%\s*(?:[–—-]|\s+to\s+)\s*(\d{1,2}(?:\.\d{1,2})?)\s*%/gi,
  ];

  for (const regex of patterns) {
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      if (isExcludedSecondaryAprContext(text, match.index)) continue;
      const min = parseFloat(match[1]);
      const max = parseFloat(match[2]);
      if (Number.isFinite(min) && Number.isFinite(max)) {
        results.push({
          min,
          max,
          raw: match[0],
          start: match.index,
          end: match.index + match[0].length,
        });
      }
    }
  }

  return results;
}

function extractSingleAprsWithSpans(
  text: string,
  excludedSpans: Array<{ start: number; end: number }>,
): SingleValueSpan[] {
  const results: SingleValueSpan[] = [];
  const patterns = [
    /\b(\d{1,2}(?:\.\d{1,2})?)\s*%\s*(?:variable\s+|fixed\s+)?(?:APR|Annual\s+Percentage\s+Rate)\b/gi,
    /\b(?:APR|Annual\s+Percentage\s+Rate)\s*(?::|of|from|as\s+low\s+as|starting\s+at)\s*(\d{1,2}(?:\.\d{1,2})?)\s*%/gi,
  ];

  const overlapsExcluded = (start: number, end: number): boolean =>
    excludedSpans.some((s) => start < s.end && end > s.start);

  for (const regex of patterns) {
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      const start = match.index;
      const end = start + match[0].length;
      if (overlapsExcluded(start, end)) continue;
      if (isExcludedSecondaryAprContext(text, start)) continue;

      // Skip intro APRs (e.g. "0% Intro APR" or "0% APR 15 Months")
      const surrounding = text.slice(
        Math.max(0, start - 15),
        Math.min(text.length, end + 30),
      );
      if (
        /\bintro(?:ductory)?\b/i.test(surrounding) ||
        /\b0(?:\.0+)?%\s*(?:APR|interest)\s+(?:for\s+)?\d{1,2}\s*(?:months?|mos?)\b/i.test(
          surrounding,
        )
      ) {
        continue;
      }

      const value = parseFloat(match[1]);
      if (Number.isFinite(value)) {
        results.push({
          value,
          raw: match[0],
          start,
          end,
        });
      }
    }
  }

  return results;
}

function extractBaseInterestRatesWithSpans(
  text: string,
  aprSpans: Array<{ start: number; end: number }>,
): SingleValueSpan[] {
  const results: SingleValueSpan[] = [];
  const patterns = [
    /\b(\d{1,2}\.\d{1,2})%\s*(?:fixed\s+|starter\s+)?(?:interest\s+)?rate\b/gi,
    /\b(?:rates?\s+(?:of|from|as\s+low\s+as|starting\s+at|at)|as\s+low\s+as|at|dropped\s+to)\s+(\d{1,2}\.\d{1,2})%(?!\s*(?:[–—-]\s*\d|APR|variable|fixed\s+APR|cash|back|down|origination|fee))/gi,
  ];

  const overlapsApr = (start: number, end: number): boolean =>
    aprSpans.some((s) => start < s.end && end > s.start);

  for (const regex of patterns) {
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      const start = match.index;
      const end = start + match[0].length;
      if (overlapsApr(start, end)) continue;
      const value = parseFloat(match[1]);
      if (Number.isFinite(value)) {
        results.push({ value, raw: match[0], start, end });
      }
    }
  }

  return results;
}

/**
 * Extracts structured financial claims (APRs, base rates, intro promo terms,
 * monthly payments, loan amounts, terms, origination/annual fees, disclosures)
 * from visible canonical marketing copy.
 */
export function extractClaimsFromText(text: string): ExtractedClaimsWithAliases {
  const aprRanges = extractAprRangesWithSpans(text);
  const rangeSpans = aprRanges.map((r) => ({ start: r.start, end: r.end }));
  const singleAprs = extractSingleAprsWithSpans(text, rangeSpans);
  const allAprSpans = [
    ...rangeSpans,
    ...singleAprs.map((s) => ({ start: s.start, end: s.end })),
  ];

  const aprs = uniqueNumbers([
    ...aprRanges.flatMap((r) => [r.min, r.max]),
    ...singleAprs.map((s) => s.value),
  ]);

  const baseRates = extractBaseInterestRatesWithSpans(text, allAprSpans);
  const interestRates = uniqueNumbers(baseRates.map((r) => r.value));

  // Intro APR & duration
  let introApr: number | null = null;
  let introMonths: number | null = null;
  const introWithMonths =
    /\b(\d{1,2}(?:\.\d{1,2})?)%\s*(?:intro(?:ductory)?\s+)?(?:APR|interest)\s+(?:for\s+)?(\d{1,2})\s*(?:months?|mos?)\b/i.exec(
      text,
    );
  if (introWithMonths) {
    introApr = parseFloat(introWithMonths[1]);
    introMonths = parseInt(introWithMonths[2], 10);
  } else {
    const introOnly = /\b(\d{1,2}(?:\.\d{1,2})?)%\s*intro(?:ductory)?\s*APR\b/i.exec(
      text,
    );
    if (introOnly) {
      introApr = parseFloat(introOnly[1]);
    }
  }

  // Origination fee range
  let originationFeeRange: { minPct: number; maxPct: number } | null = null;
  const origRangeMatch =
    /\borigination\s+fees?\s+(?:of|between|from)?\s*(\d+(?:\.\d+)?)\s*%?\s*(?:[–—-]|\s+and\s+|\s+to\s+)\s*(\d+(?:\.\d+)?)\s*%/i.exec(
      text,
    ) ??
    /\b(\d+(?:\.\d+)?)\s*%?\s*(?:[–—-]|\s+to\s+)\s*(\d+(?:\.\d+)?)\s*%\s*origination\s+fees?\b/i.exec(
      text,
    );

  if (origRangeMatch) {
    originationFeeRange = {
      minPct: parseFloat(origRangeMatch[1]),
      maxPct: parseFloat(origRangeMatch[2]),
    };
  } else {
    const singleOrig =
      /\borigination\s+fee\s+(?:of\s+)?(\d+(?:\.\d+)?)\s*%/i.exec(text);
    if (singleOrig) {
      const pct = parseFloat(singleOrig[1]);
      originationFeeRange = { minPct: pct, maxPct: pct };
    }
  }

  // Annual fee
  let annualFee: number | null = null;
  const annualFeeMatch =
    /\$(\d[\d,]*(?:\.\d{2})?)\s*annual\s+fee\b/i.exec(text) ??
    /\bannual\s+fee\s*(?::|of)\s*\$(\d[\d,]*(?:\.\d{2})?)/i.exec(text);
  if (annualFeeMatch) {
    annualFee = parseFloat(annualFeeMatch[1].replace(/,/g, ''));
  } else if (/\bno\s+annual\s+fee\b/i.test(text)) {
    annualFee = 0;
  }

  // Monthly payments
  const paymentNums: number[] = [];
  const paymentPatterns = [
    /\$(\d[\d,]*(?:\.\d{2})?)\s*(?:\/\s*(?:mo|month)\b|per\s+month\b)/gi,
    /monthly\s+(?:P&I\s+)?payments?\s+of\s+\$(\d[\d,]*(?:\.\d{2})?)/gi,
  ];
  for (const regex of paymentPatterns) {
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      paymentNums.push(parseFloat(match[1].replace(/,/g, '')));
    }
  }
  const monthlyPayments = uniqueNumbers(paymentNums);

  // Loan amounts (typically >= $1,000, excluding payments/bonuses/caps)
  const loanAmountNums: number[] = [];
  const amountRegex = /\$(\d{1,3}(?:,\d{3})+|\d{4,7})(?:\.\d{2})?/g;
  let amtMatch: RegExpExecArray | null;
  while ((amtMatch = amountRegex.exec(text)) !== null) {
    const after = text.slice(
      amtMatch.index + amtMatch[0].length,
      amtMatch.index + amtMatch[0].length + 24,
    );
    if (
      /^\s*(?:\/\s*(?:mo|month|qtr|quarter|yr)|per\s+month|cash\s+bonus|bonus|annual\s+fee)/i.test(
        after,
      )
    ) {
      continue;
    }
    const val = parseFloat(amtMatch[1].replace(/,/g, ''));
    if (val >= 1000 && !monthlyPayments.includes(val)) {
      loanAmountNums.push(val);
    }
  }
  const loanAmounts = uniqueNumbers(loanAmountNums);

  // Term months
  const termNums: number[] = [];
  const monthsRegex =
    /\b(\d{1,3})\s*(?:monthly\s+(?:P&I\s+)?payments?|months?|mos?)\b/gi;
  let termMatch: RegExpExecArray | null;
  while ((termMatch = monthsRegex.exec(text)) !== null) {
    const m = parseInt(termMatch[1], 10);
    if (m > 0 && m <= 480) termNums.push(m);
  }
  const yearsRegex = /\b(\d{1,2})[- ]?(?:year|yr)\b/gi;
  let yrMatch: RegExpExecArray | null;
  while ((yrMatch = yearsRegex.exec(text)) !== null) {
    const y = parseInt(yrMatch[1], 10);
    if (y >= 1 && y <= 40) termNums.push(y * 12);
  }
  const termMonths = uniqueNumbers(termNums);

  // Promo offer claims
  const promoOfferClaims: string[] = [];
  const promoPatterns = [
    /\bup\s+to\s+\d+(?:\.\d+)?%\s*(?:cash\s*back|back|points)\b/gi,
    /\$\d{2,4}\s+(?:cash\s+)?bonus\b/gi,
    /\b0(?:\.0+)?%\s*(?:intro(?:ductory)?\s+)?(?:APR|interest)\s+(?:for\s+)?\d{1,2}\s*(?:months?|mos?)\b/gi,
  ];
  for (const regex of promoPatterns) {
    let m: RegExpExecArray | null;
    while ((m = regex.exec(text)) !== null) {
      promoOfferClaims.push(m[0]);
    }
  }

  const hasNmlsNumber = /\bNMLS\s*#?\s*\d{4,7}\b/i.test(text);
  const hasEqualHousing = /\bEqual\s+Housing\s+Opportunity\b/i.test(text);
  const hasAprLabel = /\b(?:APR|Annual\s+Percentage\s+Rate)\b/i.test(text);
  const hasStopOptOut = /\bReply\s+STOP\b/i.test(text);
  const hasPhysicalAddress =
    /\b\d{2,5}\s+[A-Za-z0-9.\s]+(?:Street|St\.?|Avenue|Ave\.?|Boulevard|Blvd\.?|Road|Rd\.?|Drive|Dr\.?|Way|Lane|Ln\.?|Plaza|Suite|Ste\.?|Floor)\b/i.test(
      text,
    ) || /\bP\.?\s*O\.?\s*Box\s+\d+\b/i.test(text);
  const hasUnsubscribe =
    /\b(?:unsubscribe|opt[- ]?out|manage\s+email\s+preferences)\b/i.test(text);

  const origFeePcts = originationFeeRange
    ? uniqueNumbers([originationFeeRange.minPct, originationFeeRange.maxPct])
    : [];

  return {
    aprs,
    interestRates,
    introApr,
    introMonths,
    originationFeeRange,
    annualFee,
    monthlyPayments,
    loanAmounts,
    termMonths,
    promoOfferClaims,
    hasNmlsNumber,
    hasEqualHousing,
    hasAprLabel,
    hasStopOptOut,
    hasPhysicalAddress,
    hasUnsubscribe,
    // Snake_case aliases matching spec contract
    aprs_pct: aprs,
    base_rates_pct: interestRates,
    monthly_payments_usd: monthlyPayments,
    term_months: termMonths,
    orig_fee_pcts: origFeePcts,
    annual_fee_usd: annualFee,
  };
}

export function mapRateCardRowToDTO(
  row: RateCardEntryRow,
  linkedLiveAssetCount?: number,
): RateCardEntryDTO {
  return {
    id: row.id,
    product: row.product as Product,
    productName: row.productName,
    minApr: row.minApr ?? null,
    maxApr: row.maxApr ?? null,
    baseRate: row.baseRate ?? null,
    introApr: row.introApr ?? null,
    introMonths: row.introMonths ?? null,
    originationFeeMinPct: row.originationFeeMinPct ?? null,
    originationFeeMaxPct: row.originationFeeMaxPct ?? null,
    annualFee: row.annualFee ?? null,
    repLoanAmount: row.repLoanAmount ?? null,
    repTermMonths: row.repTermMonths ?? null,
    repMonthlyPayment: row.repMonthlyPayment ?? null,
    repExampleText: row.repExampleText,
    promoExpiresAt: row.promoExpiresAt ?? null,
    effectiveAt: row.effectiveAt,
    version: row.version,
    updatedBy: row.updatedBy,
    updatedAt: row.updatedAt,
    ...(linkedLiveAssetCount !== undefined ? { linkedLiveAssetCount } : {}),
  };
}

export type RateCardLike =
  | RateCardEntryDTO
  | RateCardEntryRow
  | NewRateCardEntryRow;

export interface RateDriftEvaluation {
  finding: DraftFinding;
  quotedValue: string;
  expectedValue: string;
  reason: string;
}

function formatPct(value: number): string {
  return `${value.toFixed(2)}%`;
}

/**
 * Evaluates visible canonical copy against ClearPath's live rate card entry.
 * Returns a CRITICAL RATE-DRIFT-01 finding if any advertised APR, base rate,
 * intro promo, origination fee, annual fee, or expired promo diverges.
 */
export function evaluateRateCardDrift(
  canonicalText: string,
  product: Product,
  rateCardEntry: RateCardLike | null | undefined,
  now: Date = new Date(),
): RateDriftEvaluation | null {
  if (!rateCardEntry) return null;

  const claims = extractClaimsFromText(canonicalText);
  const aprRanges = extractAprRangesWithSpans(canonicalText);
  const rangeSpans = aprRanges.map((r) => ({ start: r.start, end: r.end }));
  const singleAprs = extractSingleAprsWithSpans(canonicalText, rangeSpans);
  const allAprSpans = [
    ...rangeSpans,
    ...singleAprs.map((s) => ({ start: s.start, end: s.end })),
  ];
  const baseRates = extractBaseInterestRatesWithSpans(canonicalText, allAprSpans);

  const minApr = rateCardEntry.minApr;
  const maxApr = rateCardEntry.maxApr;

  const expectedAprRangeStr =
    minApr !== null && minApr !== undefined && maxApr !== null && maxApr !== undefined
      ? `${formatPct(minApr)}–${formatPct(maxApr)} APR`
      : minApr !== null && minApr !== undefined
        ? `${formatPct(minApr)} APR`
        : 'live rate card APR';

  // 1. Explicit APR Range check (e.g. "7.49%–24.99% APR" vs live "7.99%–24.99% APR")
  if (minApr !== null && minApr !== undefined && maxApr !== null && maxApr !== undefined) {
    for (const range of aprRanges) {
      const minDiverges = Math.abs(range.min - minApr) > 0.005;
      const maxDiverges = Math.abs(range.max - maxApr) > 0.005;
      if (minDiverges || maxDiverges) {
        const reason =
          range.min < minApr - 0.001
            ? `Advertised floor APR (${formatPct(range.min)}) is below live ${rateCardEntry.id} v${rateCardEntry.version} minimum (${formatPct(minApr)}).`
            : `Advertised APR range (${formatPct(range.min)}–${formatPct(range.max)}) diverges from live ${rateCardEntry.id} v${rateCardEntry.version} (${formatPct(minApr)}–${formatPct(maxApr)}).`;

        const isVariableOrder = /variable\s+(?:purchase\s+)?APR\s+(?:of|from|:)/i.test(
          range.raw,
        );
        const suggestedRewrite = isVariableOrder
          ? `variable APR of ${formatPct(minApr)}–${formatPct(maxApr)}`
          : /variable/i.test(range.raw)
            ? `${formatPct(minApr)}–${formatPct(maxApr)} variable APR`
            : `${formatPct(minApr)}–${formatPct(maxApr)} APR`;

        return {
          quotedValue: range.raw,
          expectedValue: expectedAprRangeStr,
          reason,
          finding: {
            ruleId: 'RATE-DRIFT-01',
            ruleName: 'Live Rate-Card Divergence',
            ruleDomain: RuleDomain.RATE_INTEGRITY,
            source: FindingSource.RATE_CARD_ENGINE,
            severity: Severity.CRITICAL,
            title: `Stale APR range conflicts with live ${rateCardEntry.productName} rate card`,
            explanation: `${reason} Reg Z requires advertised credit terms to be actually available.`,
            statutoryCitation: RATE_DRIFT_CITATION,
            exactQuote: range.raw,
            spanStart: range.start,
            spanEnd: range.end,
            suggestedRewrite,
            recommendedDisclosureId:
              product === Product.PERSONAL_LOAN
                ? 'DISC-PL-RANGE'
                : product === Product.CREDIT_CARD
                  ? 'DISC-CC-INTRO'
                  : 'DISC-MTG-ESCROW',
            quarantinedPayload: null,
            status: FindingStatus.OPEN,
            dismissRationaleCode: null,
            dismissRationaleNote: null,
            dismissedBy: null,
            dismissedByRole: null,
            dismissedAt: null,
          },
        };
      }
    }
  }

  const isArmCopy = /\b(?:ARM|adjustable|5\/1|7\/1|5\/6|7\/6|step[- ]rate)\b/i.test(
    canonicalText,
  );

  // 2. Single APR check (below floor, above ceiling, single-rate product mismatch,
  //    or floor-anchored "as low as / from / starting at X% APR" downward drift)
  for (const single of singleAprs) {
    let reason: string | null = null;
    const prefixWindow = canonicalText.slice(
      Math.max(0, single.start - 32),
      single.start + single.raw.length,
    );
    const isFloorAnchoredClaim =
      /\b(?:as\s+low\s+as|starting\s+at|rates?\s+from|from)\s+\d{1,2}(?:\.\d{1,2})?%\s*(?:fixed\s+|variable\s+)?(?:APR|Annual\s+Percentage\s+Rate)\b/i.test(
        prefixWindow,
      ) ||
      /\b(?:APR|Annual\s+Percentage\s+Rate)\s+(?:as\s+low\s+as|starting\s+at|from)\s+\d{1,2}(?:\.\d{1,2})?%/i.test(
        prefixWindow,
      );
    const isSingleRateProduct =
      (product === Product.MORTGAGE_PREQUAL && !isArmCopy) ||
      maxApr === null ||
      maxApr === undefined;

    if (minApr !== null && minApr !== undefined && single.value < minApr - 0.001) {
      reason = `Advertised ${formatPct(single.value)} APR is below live ${rateCardEntry.id} v${rateCardEntry.version} floor (${formatPct(minApr)} APR).`;
    } else if (
      maxApr !== null &&
      maxApr !== undefined &&
      single.value > maxApr + 0.001
    ) {
      reason = `Advertised ${formatPct(single.value)} APR exceeds live ${rateCardEntry.id} v${rateCardEntry.version} ceiling (${formatPct(maxApr)} APR).`;
    } else if (
      isSingleRateProduct &&
      minApr !== null &&
      minApr !== undefined &&
      Math.abs(single.value - minApr) > 0.005
    ) {
      reason = `Advertised ${formatPct(single.value)} APR diverges from live ${rateCardEntry.id} v${rateCardEntry.version} published rate (${formatPct(minApr)} APR).`;
    } else if (
      isFloorAnchoredClaim &&
      minApr !== null &&
      minApr !== undefined &&
      Math.abs(single.value - minApr) > 0.005
    ) {
      reason = `Floor-anchored "${single.raw}" claim diverges from live ${rateCardEntry.id} v${rateCardEntry.version} minimum (${formatPct(minApr)} APR).`;
    }

    if (reason) {
      return {
        quotedValue: single.raw,
        expectedValue: expectedAprRangeStr,
        reason,
        finding: {
          ruleId: 'RATE-DRIFT-01',
          ruleName: 'Live Rate-Card Divergence',
          ruleDomain: RuleDomain.RATE_INTEGRITY,
          source: FindingSource.RATE_CARD_ENGINE,
          severity: Severity.CRITICAL,
          title: `Advertised APR (${formatPct(single.value)}) diverges from live rate card`,
          explanation: `${reason} Sync copy to live ClearPath rate card terms before publication or take down immediately.`,
          statutoryCitation: RATE_DRIFT_CITATION,
          exactQuote: single.raw,
          spanStart: single.start,
          spanEnd: single.end,
          suggestedRewrite:
            product === Product.MORTGAGE_PREQUAL && minApr != null
              ? `${formatPct(minApr)} APR`
              : isFloorAnchoredClaim && minApr != null
                ? `${formatPct(minApr)} APR`
                : expectedAprRangeStr,
          recommendedDisclosureId:
            product === Product.PERSONAL_LOAN
              ? 'DISC-PL-RANGE'
              : product === Product.CREDIT_CARD
                ? 'DISC-CC-PRICING'
                : 'DISC-MTG-ESCROW',
          quarantinedPayload: null,
          status: FindingStatus.OPEN,
          dismissRationaleCode: null,
          dismissRationaleNote: null,
          dismissedBy: null,
          dismissedByRole: null,
          dismissedAt: null,
        },
      };
    }
  }

  // 3. Mortgage 30-Yr Fixed base interest rate check (skip ARM/adjustable starter rates)
  if (
    product === Product.MORTGAGE_PREQUAL &&
    !isArmCopy &&
    rateCardEntry.baseRate !== null &&
    rateCardEntry.baseRate !== undefined
  ) {
    for (const base of baseRates) {
      if (Math.abs(base.value - rateCardEntry.baseRate) > 0.005) {
        const expected = `${formatPct(rateCardEntry.baseRate)} interest rate (${formatPct(minApr ?? rateCardEntry.baseRate)} APR)`;
        const reason = `Advertised mortgage rate (${formatPct(base.value)}) diverges from live ${rateCardEntry.id} v${rateCardEntry.version} base rate (${formatPct(rateCardEntry.baseRate)}).`;
        return {
          quotedValue: base.raw,
          expectedValue: expected,
          reason,
          finding: {
            ruleId: 'RATE-DRIFT-01',
            ruleName: 'Live Rate-Card Divergence',
            ruleDomain: RuleDomain.RATE_INTEGRITY,
            source: FindingSource.RATE_CARD_ENGINE,
            severity: Severity.CRITICAL,
            title: `Stale mortgage interest rate (${formatPct(base.value)})`,
            explanation: `${reason} Update to the current published mortgage rate card and representative payment example.`,
            statutoryCitation: RATE_DRIFT_CITATION,
            exactQuote: base.raw,
            spanStart: base.start,
            spanEnd: base.end,
            suggestedRewrite: expected,
            recommendedDisclosureId: 'DISC-MTG-ESCROW',
            quarantinedPayload: null,
            status: FindingStatus.OPEN,
            dismissRationaleCode: null,
            dismissRationaleNote: null,
            dismissedBy: null,
            dismissedByRole: null,
            dismissedAt: null,
          },
        };
      }
    }
  }

  // 4. Credit Card intro APR / intro months / annual fee check
  if (product === Product.CREDIT_CARD) {
    const introMismatch =
      claims.introApr !== null &&
      claims.introApr !== undefined &&
      rateCardEntry.introApr !== null &&
      rateCardEntry.introApr !== undefined &&
      Math.abs(claims.introApr - rateCardEntry.introApr) > 0.005;

    const monthsMismatch =
      claims.introMonths !== null &&
      claims.introMonths !== undefined &&
      rateCardEntry.introMonths !== null &&
      rateCardEntry.introMonths !== undefined &&
      claims.introMonths !== rateCardEntry.introMonths;

    if (introMismatch || monthsMismatch) {
      const m =
        /\b\d{1,2}(?:\.\d{1,2})?%\s*(?:intro(?:ductory)?\s+)?(?:APR|interest)\s+(?:for\s+)?\d{1,2}\s*(?:months?|mos?)\b/i.exec(
          canonicalText,
        );
      const quoted = m?.[0] ?? `${claims.introApr ?? 0}% for ${claims.introMonths ?? '?'} months`;
      const expected = `${rateCardEntry.introApr ?? 0}% Intro APR for ${rateCardEntry.introMonths ?? 15} months`;
      const reason = `Advertised introductory offer ("${quoted}") does not match live ${rateCardEntry.id} v${rateCardEntry.version} (${expected}).`;

      return {
        quotedValue: quoted,
        expectedValue: expected,
        reason,
        finding: {
          ruleId: 'RATE-DRIFT-01',
          ruleName: 'Live Rate-Card Divergence',
          ruleDomain: RuleDomain.RATE_INTEGRITY,
          source: FindingSource.RATE_CARD_ENGINE,
          severity: Severity.CRITICAL,
          title: 'Introductory APR offer diverges from live card rate card',
          explanation: reason,
          statutoryCitation: RATE_DRIFT_CITATION,
          exactQuote: m ? m[0] : null,
          spanStart: m ? m.index : null,
          spanEnd: m ? m.index + m[0].length : null,
          suggestedRewrite: `${expected} on purchases, then ${expectedAprRangeStr.replace(' APR', ' variable APR')}`,
          recommendedDisclosureId: 'DISC-CC-INTRO',
          quarantinedPayload: null,
          status: FindingStatus.OPEN,
          dismissRationaleCode: null,
          dismissRationaleNote: null,
          dismissedBy: null,
          dismissedByRole: null,
          dismissedAt: null,
        },
      };
    }

    if (
      claims.annualFee !== null &&
      claims.annualFee !== undefined &&
      rateCardEntry.annualFee !== null &&
      rateCardEntry.annualFee !== undefined &&
      Math.abs(claims.annualFee - rateCardEntry.annualFee) > 0.01
    ) {
      const m =
        /\$\d[\d,]*(?:\.\d{2})?\s*annual\s+fee\b|\bannual\s+fee\s*(?::|of)\s*\$\d[\d,]*(?:\.\d{2})?|\bno\s+annual\s+fee\b/i.exec(
          canonicalText,
        );
      const quoted = m?.[0] ?? `$${claims.annualFee} annual fee`;
      const expected = `$${rateCardEntry.annualFee} annual fee`;
      const reason = `Advertised annual fee (${quoted}) conflicts with live ${rateCardEntry.id} v${rateCardEntry.version} (${expected}).`;
      return {
        quotedValue: quoted,
        expectedValue: expected,
        reason,
        finding: {
          ruleId: 'RATE-DRIFT-01',
          ruleName: 'Live Rate-Card Divergence',
          ruleDomain: RuleDomain.RATE_INTEGRITY,
          source: FindingSource.RATE_CARD_ENGINE,
          severity: Severity.CRITICAL,
          title: 'Advertised annual fee diverges from live rate card',
          explanation: reason,
          statutoryCitation: RATE_DRIFT_CITATION,
          exactQuote: m ? m[0] : null,
          spanStart: m ? m.index : null,
          spanEnd: m ? m.index + m[0].length : null,
          suggestedRewrite: expected,
          recommendedDisclosureId: 'DISC-CC-PRICING',
          quarantinedPayload: null,
          status: FindingStatus.OPEN,
          dismissRationaleCode: null,
          dismissRationaleNote: null,
          dismissedBy: null,
          dismissedByRole: null,
          dismissedAt: null,
        },
      };
    }
  }

  // 5. Personal Loan origination fee range check
  if (
    product === Product.PERSONAL_LOAN &&
    claims.originationFeeRange &&
    rateCardEntry.originationFeeMinPct !== null &&
    rateCardEntry.originationFeeMinPct !== undefined &&
    rateCardEntry.originationFeeMaxPct !== null &&
    rateCardEntry.originationFeeMaxPct !== undefined
  ) {
    const minDiff = Math.abs(
      claims.originationFeeRange.minPct - rateCardEntry.originationFeeMinPct,
    );
    const maxDiff = Math.abs(
      claims.originationFeeRange.maxPct - rateCardEntry.originationFeeMaxPct,
    );
    if (minDiff > 0.05 || maxDiff > 0.05) {
      const m =
        /\borigination\s+fees?\s+(?:of|between|from)?\s*\d+(?:\.\d+)?%?\s*(?:[–—-]|\s+and\s+|\s+to\s+)\s*\d+(?:\.\d+)?%/i.exec(
          canonicalText,
        );
      const quoted =
        m?.[0] ??
        `${claims.originationFeeRange.minPct}%–${claims.originationFeeRange.maxPct}% origination fee`;
      const expected = `${rateCardEntry.originationFeeMinPct}%–${rateCardEntry.originationFeeMaxPct}% origination fee`;
      const reason = `Advertised origination fee (${quoted}) conflicts with live ${rateCardEntry.id} v${rateCardEntry.version} (${expected}).`;

      return {
        quotedValue: quoted,
        expectedValue: expected,
        reason,
        finding: {
          ruleId: 'RATE-DRIFT-01',
          ruleName: 'Live Rate-Card Divergence',
          ruleDomain: RuleDomain.RATE_INTEGRITY,
          source: FindingSource.RATE_CARD_ENGINE,
          severity: Severity.CRITICAL,
          title: 'Origination fee range diverges from live rate card',
          explanation: reason,
          statutoryCitation: RATE_DRIFT_CITATION,
          exactQuote: m ? m[0] : null,
          spanStart: m ? m.index : null,
          spanEnd: m ? m.index + m[0].length : null,
          suggestedRewrite: `Origination fees of ${rateCardEntry.originationFeeMinPct}%–${rateCardEntry.originationFeeMaxPct}% are deducted from loan proceeds`,
          recommendedDisclosureId: 'DISC-PL-ORIG-FEE',
          quarantinedPayload: null,
          status: FindingStatus.OPEN,
          dismissRationaleCode: null,
          dismissRationaleNote: null,
          dismissedBy: null,
          dismissedByRole: null,
          dismissedAt: null,
        },
      };
    }
  }

  // 5b. Representative monthly payment amortization accuracy check (>$0.50 drift)
  // Evaluates payment math when copy quotes an APR/representative payment with
  // principal & term (or matches rate card repLoanAmount/repTermMonths).
  if (
    !isArmCopy &&
    (product === Product.PERSONAL_LOAN || product === Product.MORTGAGE_PREQUAL) &&
    claims.monthlyPayments.length > 0 &&
    claims.loanAmounts.length > 0 &&
    claims.termMonths.length > 0
  ) {
    const hasRepresentativePaymentContext =
      claims.hasAprLabel ||
      /\b(?:monthly\s+(?:P&I\s+)?payments?\s+of|representative\s+example|example:)\b/i.test(
        canonicalText,
      );

    if (hasRepresentativePaymentContext) {
      const paymentMatches: Array<{
        value: number;
        raw: string;
        start: number;
        end: number;
      }> = [];
      const pmtPatterns = [
        /\$(\d[\d,]*(?:\.\d{2})?)\s*(?:\/\s*(?:mo|month)\b|per\s+month\b)/gi,
        /monthly\s+(?:P&I\s+)?payments?\s+of\s+\$(\d[\d,]*(?:\.\d{2})?)/gi,
      ];
      for (const regex of pmtPatterns) {
        let pm: RegExpExecArray | null;
        while ((pm = regex.exec(canonicalText)) !== null) {
          const val = parseFloat(pm[1].replace(/,/g, ''));
          if (Number.isFinite(val) && val > 0) {
            paymentMatches.push({
              value: val,
              raw: pm[0],
              start: pm.index,
              end: pm.index + pm[0].length,
            });
          }
        }
      }

      const defaultRateForCalc =
        product === Product.MORTGAGE_PREQUAL
          ? (rateCardEntry.baseRate ?? rateCardEntry.minApr)
          : rateCardEntry.minApr;

      if (defaultRateForCalc !== null && defaultRateForCalc !== undefined) {
        for (const pmt of paymentMatches) {
          const nearbyBefore = canonicalText.slice(
            Math.max(0, pmt.start - 180),
            pmt.start,
          );
          const nearbyAfter = canonicalText.slice(
            pmt.end,
            Math.min(canonicalText.length, pmt.end + 90),
          );
          const localWindow = `${nearbyBefore} ${nearbyAfter}`;
          const localClaims = extractClaimsFromText(localWindow);

          const candidatePrincipals =
            localClaims.loanAmounts.length > 0
              ? localClaims.loanAmounts
              : claims.loanAmounts;
          const candidateTerms =
            localClaims.termMonths.length > 0
              ? localClaims.termMonths
              : claims.termMonths;

          // Pick closest/last principal & term in context (or exact repLoanAmount/repTermMonths match)
          const matchesRepExample =
            rateCardEntry.repLoanAmount != null &&
            rateCardEntry.repTermMonths != null &&
            candidatePrincipals.includes(rateCardEntry.repLoanAmount) &&
            candidateTerms.includes(rateCardEntry.repTermMonths);

          const principal = matchesRepExample
            ? rateCardEntry.repLoanAmount!
            : candidatePrincipals[candidatePrincipals.length - 1];
          const termMonths = matchesRepExample
            ? rateCardEntry.repTermMonths!
            : candidateTerms[candidateTerms.length - 1];

          // Allow valid explicit rates within live [minApr, maxApr] if quoted locally
          const localRates =
            product === Product.MORTGAGE_PREQUAL
              ? [defaultRateForCalc]
              : [
                  defaultRateForCalc,
                  ...localClaims.aprs.filter(
                    (a) =>
                      minApr != null &&
                      a >= minApr - 0.005 &&
                      (maxApr == null || a <= maxApr + 0.005),
                  ),
                ];

          const bestMatchDiff = Math.min(
            ...localRates.map((rate) => {
              const computed = computeAmortizedMonthlyPayment(
                principal,
                rate,
                termMonths,
              );
              return Math.abs(pmt.value - computed);
            }),
          );

          const expectedPmt =
            matchesRepExample &&
            rateCardEntry.repMonthlyPayment != null &&
            Math.abs(
              rateCardEntry.repMonthlyPayment -
                computeAmortizedMonthlyPayment(
                  principal,
                  defaultRateForCalc,
                  termMonths,
                ),
            ) <= 0.5
              ? rateCardEntry.repMonthlyPayment
              : computeAmortizedMonthlyPayment(
                  principal,
                  defaultRateForCalc,
                  termMonths,
                );

          if (bestMatchDiff > 0.5 && expectedPmt > 0) {
            const expectedFormatted = `$${expectedPmt.toLocaleString('en-US', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}`;
            const reason = `Advertised monthly payment (${pmt.raw}) diverges from amortized payment (${expectedFormatted}/mo) for $${principal.toLocaleString('en-US')} over ${termMonths} months at live ${rateCardEntry.id} v${rateCardEntry.version} (${formatPct(defaultRateForCalc)}).`;

            return {
              quotedValue: pmt.raw,
              expectedValue: `${expectedFormatted}/mo`,
              reason,
              finding: {
                ruleId: 'RATE-DRIFT-01',
                ruleName: 'Live Rate-Card Divergence',
                ruleDomain: RuleDomain.RATE_INTEGRITY,
                source: FindingSource.RATE_CARD_ENGINE,
                severity: Severity.CRITICAL,
                title: `Stale monthly payment (${pmt.raw}) conflicts with live rate card math`,
                explanation: `${reason} Update representative payment examples whenever rates change under 12 CFR § 1026.24(a)/(d).`,
                statutoryCitation: RATE_DRIFT_CITATION,
                exactQuote: pmt.raw,
                spanStart: pmt.start,
                spanEnd: pmt.end,
                suggestedRewrite: /monthly\s+(?:P&I\s+)?payments?\s+of/i.test(
                  pmt.raw,
                )
                  ? pmt.raw.replace(/\$\d[\d,]*(?:\.\d{2})?/, expectedFormatted)
                  : `${expectedFormatted}/mo`,
                recommendedDisclosureId:
                  product === Product.MORTGAGE_PREQUAL
                    ? 'DISC-MTG-ESCROW'
                    : 'DISC-PL-ORIG-FEE',
                quarantinedPayload: null,
                status: FindingStatus.OPEN,
                dismissRationaleCode: null,
                dismissRationaleNote: null,
                dismissedBy: null,
                dismissedByRole: null,
                dismissedAt: null,
              },
            };
          }
        }
      }
    }
  }

  // 6. Expired promotional offer check
  if (
    rateCardEntry.promoExpiresAt &&
    (claims.introApr !== null || claims.promoOfferClaims.length > 0)
  ) {
    const expMs = new Date(rateCardEntry.promoExpiresAt).getTime();
    if (!Number.isNaN(expMs) && expMs < now.getTime()) {
      const reason = `Promotional offer expired on ${rateCardEntry.promoExpiresAt.slice(0, 10)} under ${rateCardEntry.id} v${rateCardEntry.version}.`;
      return {
        quotedValue: claims.promoOfferClaims[0] ?? 'Promotional offer',
        expectedValue: 'Remove expired promotional offer',
        reason,
        finding: {
          ruleId: 'RATE-DRIFT-01',
          ruleName: 'Live Rate-Card Divergence',
          ruleDomain: RuleDomain.RATE_INTEGRITY,
          source: FindingSource.RATE_CARD_ENGINE,
          severity: Severity.CRITICAL,
          title: 'Advertised promotional offer has expired',
          explanation: `${reason} Continuing to advertise expired promotional terms violates 12 CFR § 1026.16(a) / § 1026.24(a).`,
          statutoryCitation: RATE_DRIFT_CITATION,
          exactQuote: claims.promoOfferClaims[0] ?? null,
          spanStart: claims.promoOfferClaims[0]
            ? canonicalText.indexOf(claims.promoOfferClaims[0])
            : null,
          spanEnd: claims.promoOfferClaims[0]
            ? canonicalText.indexOf(claims.promoOfferClaims[0]) +
              claims.promoOfferClaims[0].length
            : null,
          suggestedRewrite:
            'Remove expired promotional offer or update to current approved rate card terms.',
          recommendedDisclosureId: null,
          quarantinedPayload: null,
          status: FindingStatus.OPEN,
          dismissRationaleCode: null,
          dismissRationaleNote: null,
          dismissedBy: null,
          dismissedByRole: null,
          dismissedAt: null,
        },
      };
    }
  }

  return null;
}

// ----------------------------------------------------------------------------
// Rate-Card Blast Radius Preview & Atomic Execution
// ----------------------------------------------------------------------------

function buildNextRateCardRow(
  current: RateCardEntryRow,
  patch: RateCardPatch,
  actorName: string,
  nowIso: string,
): {
  nextRow: RateCardEntryRow;
  changes: Array<{
    field: string;
    from: string | number | null;
    to: string | number | null;
  }>;
} {
  const nextRow: RateCardEntryRow = {
    ...current,
    minApr: patch.minApr !== undefined ? patch.minApr : current.minApr,
    maxApr: patch.maxApr !== undefined ? patch.maxApr : current.maxApr,
    baseRate: patch.baseRate !== undefined ? patch.baseRate : current.baseRate,
    introApr: patch.introApr !== undefined ? patch.introApr : current.introApr,
    introMonths:
      patch.introMonths !== undefined ? patch.introMonths : current.introMonths,
    originationFeeMinPct:
      patch.originationFeeMinPct !== undefined
        ? patch.originationFeeMinPct
        : current.originationFeeMinPct,
    originationFeeMaxPct:
      patch.originationFeeMaxPct !== undefined
        ? patch.originationFeeMaxPct
        : current.originationFeeMaxPct,
    annualFee:
      patch.annualFee !== undefined ? patch.annualFee : current.annualFee,
    repLoanAmount:
      patch.repLoanAmount !== undefined
        ? patch.repLoanAmount
        : current.repLoanAmount,
    repTermMonths:
      patch.repTermMonths !== undefined
        ? patch.repTermMonths
        : current.repTermMonths,
    repMonthlyPayment:
      patch.repMonthlyPayment !== undefined
        ? patch.repMonthlyPayment
        : current.repMonthlyPayment,
    repExampleText:
      patch.repExampleText !== undefined
        ? patch.repExampleText
        : current.repExampleText,
    promoExpiresAt:
      patch.promoExpiresAt !== undefined
        ? patch.promoExpiresAt
        : current.promoExpiresAt,
    version: current.version + 1,
    updatedBy: actorName,
    updatedAt: nowIso,
  };

  // Auto-recompute representative monthly payment when rate changes and payment wasn't manually provided
  const rateForCalc =
    nextRow.product === Product.MORTGAGE_PREQUAL
      ? nextRow.baseRate ?? nextRow.minApr
      : nextRow.minApr;

  if (
    patch.repMonthlyPayment === undefined &&
    rateForCalc !== null &&
    nextRow.repLoanAmount &&
    nextRow.repTermMonths &&
    (nextRow.minApr !== current.minApr ||
      nextRow.baseRate !== current.baseRate ||
      nextRow.repLoanAmount !== current.repLoanAmount ||
      nextRow.repTermMonths !== current.repTermMonths)
  ) {
    const newPmt = computeAmortizedMonthlyPayment(
      nextRow.repLoanAmount,
      rateForCalc,
      nextRow.repTermMonths,
    );
    nextRow.repMonthlyPayment = newPmt;

    if (patch.repExampleText === undefined) {
      if (nextRow.product === Product.PERSONAL_LOAN) {
        nextRow.repExampleText = `A $${nextRow.repLoanAmount.toLocaleString('en-US')} personal loan at ${rateForCalc.toFixed(2)}% APR for ${nextRow.repTermMonths} months has ${nextRow.repTermMonths} monthly payments of $${newPmt.toFixed(2)}. Origination fees of ${nextRow.originationFeeMinPct ?? 1}%–${nextRow.originationFeeMaxPct ?? 6}% are deducted from loan proceeds.`;
      } else if (nextRow.product === Product.MORTGAGE_PREQUAL) {
        nextRow.repExampleText = `30-year fixed purchase loan: $${nextRow.repLoanAmount.toLocaleString('en-US')} loan (20% down), ${(nextRow.baseRate ?? rateForCalc).toFixed(2)}% interest rate (${(nextRow.minApr ?? rateForCalc).toFixed(2)}% APR), ${nextRow.repTermMonths} monthly P&I payments of $${newPmt.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}. Taxes and insurance are not included; actual payment obligation will be greater.`;
      }
    }
  }

  const trackedFields: Array<keyof RateCardPatch> = [
    'minApr',
    'maxApr',
    'baseRate',
    'introApr',
    'introMonths',
    'originationFeeMinPct',
    'originationFeeMaxPct',
    'annualFee',
    'repMonthlyPayment',
    'promoExpiresAt',
  ];

  const changes: Array<{
    field: string;
    from: string | number | null;
    to: string | number | null;
  }> = [];

  for (const field of trackedFields) {
    const prevVal = current[field] ?? null;
    const nextVal = nextRow[field] ?? null;
    if (prevVal !== nextVal) {
      changes.push({
        field,
        from: prevVal,
        to: nextVal,
      });
    }
  }

  return { nextRow, changes };
}

function buildPartnerRemediationNotice(params: {
  partnerName: string;
  assetCode: string;
  assetTitle: string;
  quotedValue: string;
  expectedValue: string;
  rateCardName: string;
  rateCardVersion: number;
  repExampleText: string;
}): string {
  return [
    `URGENT COMPLIANCE REMEDIATION NOTICE — ClearPath Financial, LLC (NMLS #194820)`,
    `Partner: ${params.partnerName}`,
    `Affected Placement: ${params.assetCode} — ${params.assetTitle}`,
    ``,
    `Effective immediately, ClearPath Financial has updated ${params.rateCardName} (Rate Card v${params.rateCardVersion}).`,
    `Your live placement currently displays "${params.quotedValue}", which conflicts with our current published terms (${params.expectedValue}) under 12 CFR § 1026.24(a) / § 1026.16(a).`,
    ``,
    `Required Action (4-hour SLA):`,
    `1. Update advertised rate copy to: ${params.expectedValue}`,
    `2. Ensure representative disclosure matches: ${params.repExampleText}`,
    `3. Submit revised placement copy via your ClearPath Partner Portal link for immediate re-verification.`,
  ].join('\n');
}

const CASCADE_CANDIDATE_STATUSES = [
  AssetStatus.APPROVED,
  AssetStatus.EXPIRING_SOON,
  AssetStatus.IN_REVIEW,
  AssetStatus.ESCALATED_LEGAL,
];

const LIVE_STATUSES = new Set<string>([
  AssetStatus.APPROVED,
  AssetStatus.EXPIRING_SOON,
]);

async function computeCascadePlan(
  dbOrTx: DbOrTx,
  workspaceId: string,
  rateCardId: string,
  patch: RateCardPatch,
  actorName: string,
  now: Date,
): Promise<{
  currentRow: RateCardEntryRow;
  nextRow: RateCardEntryRow;
  changes: RateCardCascadePreview['changes'];
  impacts: Array<{
    asset: typeof assets.$inferSelect;
    targetVersionId: string;
    canonicalText: string;
    drift: RateDriftEvaluation;
    partnerName: string | null;
    affectedItem: RateCardCascadeAffectedAsset;
    isLive: boolean;
  }>;
}> {
  const [currentRow] = await dbOrTx
    .select()
    .from(rateCardEntries)
    .where(
      and(
        eq(rateCardEntries.workspaceId, workspaceId),
        eq(rateCardEntries.id, rateCardId),
      ),
    )
    .limit(1);

  if (!currentRow) {
    throw new Error(`Rate card entry "${rateCardId}" not found.`);
  }

  const { nextRow, changes } = buildNextRateCardRow(
    currentRow,
    patch,
    actorName,
    now.toISOString(),
  );

  const [candidateAssets, partnerRows] = await Promise.all([
    dbOrTx
      .select()
      .from(assets)
      .where(
        and(
          eq(assets.workspaceId, workspaceId),
          eq(assets.product, currentRow.product),
          inArray(assets.status, CASCADE_CANDIDATE_STATUSES),
        ),
      ),
    dbOrTx
      .select()
      .from(affiliatePartners)
      .where(eq(affiliatePartners.workspaceId, workspaceId)),
  ]);

  const partnersById = new Map(partnerRows.map((p) => [p.id, p]));
  const versionIds = candidateAssets
    .map((a) =>
      LIVE_STATUSES.has(a.status)
        ? a.approvedVersionId ?? a.currentVersionId
        : a.currentVersionId,
    )
    .filter((id): id is string => Boolean(id));

  const versionRows =
    versionIds.length > 0
      ? await dbOrTx
          .select()
          .from(assetVersions)
          .where(
            and(
              eq(assetVersions.workspaceId, workspaceId),
              inArray(assetVersions.id, versionIds),
            ),
          )
      : [];

  const versionsById = new Map(versionRows.map((v) => [v.id, v]));

  const impacts: Array<{
    asset: typeof assets.$inferSelect;
    targetVersionId: string;
    canonicalText: string;
    drift: RateDriftEvaluation;
    partnerName: string | null;
    affectedItem: RateCardCascadeAffectedAsset;
    isLive: boolean;
  }> = [];

  for (const asset of candidateAssets) {
    const isLive = LIVE_STATUSES.has(asset.status);
    const targetVersionId = isLive
      ? asset.approvedVersionId ?? asset.currentVersionId
      : asset.currentVersionId;
    if (!targetVersionId) continue;

    const version = versionsById.get(targetVersionId);
    if (!version) continue;

    const drift = evaluateRateCardDrift(
      version.canonicalText,
      asset.product as Product,
      nextRow,
      now,
    );
    if (!drift) continue;

    const partner = asset.affiliatePartnerId
      ? partnersById.get(asset.affiliatePartnerId)
      : null;

    const draftRemediationNotice = partner
      ? buildPartnerRemediationNotice({
          partnerName: partner.name,
          assetCode: asset.assetCode,
          assetTitle: asset.title,
          quotedValue: drift.quotedValue,
          expectedValue: drift.expectedValue,
          rateCardName: nextRow.productName,
          rateCardVersion: nextRow.version,
          repExampleText: nextRow.repExampleText,
        })
      : null;

    impacts.push({
      asset,
      targetVersionId,
      canonicalText: version.canonicalText,
      drift,
      partnerName: partner?.name ?? null,
      isLive,
      affectedItem: {
        assetId: asset.id,
        assetCode: asset.assetCode,
        title: asset.title,
        channel: asset.channel as Channel,
        currentStatus: asset.status as AssetStatus,
        affiliatePartnerId: asset.affiliatePartnerId ?? null,
        affiliatePartnerName: partner?.name ?? null,
        quotedValue: drift.quotedValue,
        expectedValue: drift.expectedValue,
        reason: drift.reason,
        draftRemediationNotice,
      },
    });
  }

  return { currentRow, nextRow, changes, impacts };
}

/**
 * Dry-run Blast Radius preview showing every owned & affiliate asset impacted
 * by a proposed live rate-card change before committing it.
 */
export async function previewRateCardCascade(
  db: DbOrTx,
  workspaceId: string,
  rateCardId: string,
  patch: RateCardPatch,
  now: Date = new Date(),
): Promise<RateCardCascadePreview> {
  const { currentRow, nextRow, changes, impacts } = await computeCascadePlan(
    db,
    workspaceId,
    rateCardId,
    patch,
    'Preview',
    now,
  );

  const affectedAssets = impacts.map((i) => i.affectedItem);
  const affiliateAffectedCount = affectedAssets.filter(
    (a) => a.affiliatePartnerId !== null,
  ).length;
  const ownedAffectedCount = affectedAssets.length - affiliateAffectedCount;

  return {
    rateCardId: currentRow.id,
    product: currentRow.product as Product,
    productName: currentRow.productName,
    currentVersion: currentRow.version,
    nextVersion: nextRow.version,
    changes,
    affectedCount: affectedAssets.length,
    ownedAffectedCount,
    affiliateAffectedCount,
    affectedAssets,
  };
}

/**
 * Atomically publishes a rate-card update, flips impacted live assets to
 * STALE_RATE_DRIFT with 4h SLA, attaches RATE-DRIFT-01 findings, creates
 * drift_events & partner remediation notices, updates affiliate health scores,
 * flags in-flight assets, and appends tamper-evident SHA-256 audit events.
 */
export async function executeRateCardCascade(
  db: AppDb,
  workspaceId: string,
  rateCardId: string,
  patch: RateCardPatch,
  actor: RateCardActor,
  now: Date = new Date(),
): Promise<RateCardCascadeResult> {
  const nowIso = now.toISOString();

  return db.transaction(async (tx) => {
    const { currentRow, nextRow, changes, impacts } = await computeCascadePlan(
      tx,
      workspaceId,
      rateCardId,
      patch,
      actor.name,
      now,
    );

    // 1. Update live rate_card_entries row (version += 1)
    await tx
      .update(rateCardEntries)
      .set({
        minApr: nextRow.minApr,
        maxApr: nextRow.maxApr,
        baseRate: nextRow.baseRate,
        introApr: nextRow.introApr,
        introMonths: nextRow.introMonths,
        originationFeeMinPct: nextRow.originationFeeMinPct,
        originationFeeMaxPct: nextRow.originationFeeMaxPct,
        annualFee: nextRow.annualFee,
        repLoanAmount: nextRow.repLoanAmount,
        repTermMonths: nextRow.repTermMonths,
        repMonthlyPayment: nextRow.repMonthlyPayment,
        repExampleText: nextRow.repExampleText,
        promoExpiresAt: nextRow.promoExpiresAt,
        version: nextRow.version,
        updatedBy: actor.name,
        updatedAt: nowIso,
      })
      .where(
        and(
          eq(rateCardEntries.workspaceId, workspaceId),
          eq(rateCardEntries.id, rateCardId),
        ),
      );

    await appendAuditEvent(tx, workspaceId, {
      eventType: AuditEventType.RATE_CARD_UPDATED,
      actorName: actor.name,
      actorRole: actor.role,
      entityType: 'RATE_CARD',
      entityId: rateCardId,
      summary: `Updated ${nextRow.productName} rate card to v${nextRow.version}`,
      payload: {
        rateCardId,
        previousVersion: currentRow.version,
        newVersion: nextRow.version,
        changes,
      },
      createdAt: nowIso,
    });

    const flaggedAssetIds: string[] = [];
    const createdDriftEventIds: string[] = [];
    const impactedPartnerIds = new Set<string>();

    // 2. Process every impacted asset (live -> STALE_RATE_DRIFT, in-flight -> flag & escalate)
    for (const impact of impacts) {
      const { asset, targetVersionId, drift, isLive, affectedItem } = impact;
      flaggedAssetIds.push(asset.id);
      if (asset.affiliatePartnerId) {
        impactedPartnerIds.add(asset.affiliatePartnerId);
      }

      // Upsert deduplicated RATE-DRIFT-01 finding on the target version
      const findingId = `fnd_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
      await tx
        .insert(findings)
        .values({
          workspaceId,
          id: findingId,
          assetId: asset.id,
          assetVersionId: targetVersionId,
          ruleId: 'RATE-DRIFT-01',
          source: FindingSource.RATE_CARD_ENGINE,
          severity: Severity.CRITICAL,
          title: drift.finding.title,
          explanation: drift.finding.explanation,
          statutoryCitation: drift.finding.statutoryCitation,
          exactQuote: drift.finding.exactQuote,
          spanStart: drift.finding.spanStart,
          spanEnd: drift.finding.spanEnd,
          suggestedRewrite: drift.finding.suggestedRewrite,
          recommendedDisclosureId: drift.finding.recommendedDisclosureId ?? null,
          quarantinedPayload: null,
          status: FindingStatus.OPEN,
          dismissRationaleCode: null,
          dismissRationaleNote: null,
          dismissedBy: null,
          dismissedByRole: null,
          dismissedAt: null,
          createdAt: nowIso,
        })
        .onConflictDoUpdate({
          target: [findings.workspaceId, findings.assetVersionId, findings.ruleId],
          set: {
            severity: Severity.CRITICAL,
            title: drift.finding.title,
            explanation: drift.finding.explanation,
            statutoryCitation: drift.finding.statutoryCitation,
            exactQuote: drift.finding.exactQuote,
            spanStart: drift.finding.spanStart,
            spanEnd: drift.finding.spanEnd,
            suggestedRewrite: drift.finding.suggestedRewrite,
            status: FindingStatus.OPEN,
            dismissRationaleCode: null,
            dismissRationaleNote: null,
            dismissedBy: null,
            dismissedByRole: null,
            dismissedAt: null,
          },
        });

      // Recompute deterministic risk score & routing tier across all open findings on version
      const versionFindings = await tx
        .select()
        .from(findings)
        .where(
          and(
            eq(findings.workspaceId, workspaceId),
            eq(findings.assetVersionId, targetVersionId),
          ),
        );

      const scoring = computeRiskAndRouting({
        findings: versionFindings.map((f) => ({
          ruleId: f.ruleId,
          severity: f.severity as Severity,
          status: f.status,
        })),
        channel: asset.channel as Channel,
        product: asset.product as Product,
        expiresAt: asset.expiresAt,
        assetId: asset.id,
        now,
      });

      if (isLive) {
        const driftSlaDueAt = computeSlaDueAt(
          {
            riskTier: RiskTier.TIER_2_LEGAL,
            product: asset.product as Product,
            status: AssetStatus.STALE_RATE_DRIFT,
          },
          now,
        ).toISOString();

        await tx
          .update(assets)
          .set({
            status: AssetStatus.STALE_RATE_DRIFT,
            riskScore: scoring.riskScore,
            riskTier: RiskTier.TIER_2_LEGAL,
            slaDueAt: driftSlaDueAt,
            slaPausedAt: null,
            cleanPassBadge: null,
            updatedAt: nowIso,
          })
          .where(
            and(eq(assets.workspaceId, workspaceId), eq(assets.id, asset.id)),
          );

        const driftId = `DRIFT-${crypto.randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`;
        createdDriftEventIds.push(driftId);

        await tx.insert(driftEvents).values({
          workspaceId,
          id: driftId,
          assetId: asset.id,
          affiliatePartnerId: asset.affiliatePartnerId ?? null,
          driftType: DriftType.RATE_CARD_CHANGE,
          severity: Severity.CRITICAL,
          status: DriftStatus.OPEN,
          summary: drift.reason,
          baselineSnapshot: `${drift.quotedValue} (approved against ${currentRow.id} v${currentRow.version})`,
          observedSnapshot: `${drift.expectedValue} (live ${nextRow.id} v${nextRow.version})`,
          diffDetailsJson: JSON.stringify({
            rateCardId: nextRow.id,
            rateCardVersion: nextRow.version,
            quotedValue: drift.quotedValue,
            expectedValue: drift.expectedValue,
            changes,
          }),
          cloakingPayload: null,
          remediationNoticeBody: affectedItem.draftRemediationNotice,
          remediationSentAt: null,
          remediationSentBy: null,
          detectedAt: nowIso,
          resolvedAt: null,
        });

        await appendAuditEvent(tx, workspaceId, {
          eventType: AuditEventType.DRIFT_DETECTED,
          actorName: actor.name,
          actorRole: actor.role,
          entityType: 'DRIFT_EVENT',
          entityId: driftId,
          assetId: asset.id,
          summary: `${asset.assetCode} flipped to STALE_RATE_DRIFT after ${nextRow.id} v${nextRow.version} rate update`,
          payload: {
            driftId,
            assetCode: asset.assetCode,
            previousStatus: asset.status,
            newStatus: AssetStatus.STALE_RATE_DRIFT,
            quotedValue: drift.quotedValue,
            expectedValue: drift.expectedValue,
            slaDueAt: driftSlaDueAt,
          },
          createdAt: nowIso,
        });
      } else {
        // In-flight asset: attach finding, recompute risk, escalate to legal
        await tx
          .update(assets)
          .set({
            status: AssetStatus.ESCALATED_LEGAL,
            riskScore: scoring.riskScore,
            riskTier: RiskTier.TIER_2_LEGAL,
            cleanPassBadge: null,
            updatedAt: nowIso,
          })
          .where(
            and(eq(assets.workspaceId, workspaceId), eq(assets.id, asset.id)),
          );

        await appendAuditEvent(tx, workspaceId, {
          eventType: AuditEventType.ASSET_MARKED_STALE,
          actorName: actor.name,
          actorRole: actor.role,
          entityType: 'ASSET',
          entityId: asset.id,
          assetId: asset.id,
          summary: `In-flight ${asset.assetCode} flagged with RATE-DRIFT-01 after ${nextRow.id} v${nextRow.version} update`,
          payload: {
            assetCode: asset.assetCode,
            quotedValue: drift.quotedValue,
            expectedValue: drift.expectedValue,
            riskScore: scoring.riskScore,
          },
          createdAt: nowIso,
        });
      }
    }

    // 3. Recompute partner health scores for affected affiliate partners
    if (impactedPartnerIds.size > 0) {
      const thirtyDaysAgoMs = now.getTime() - 30 * 24 * 60 * 60 * 1000;
      const [allPartnerAssets, allWorkspaceDrifts, allWorkspaceFindings, allPartners] =
        await Promise.all([
          tx
            .select()
            .from(assets)
            .where(eq(assets.workspaceId, workspaceId)),
          tx
            .select()
            .from(driftEvents)
            .where(eq(driftEvents.workspaceId, workspaceId)),
          tx
            .select()
            .from(findings)
            .where(eq(findings.workspaceId, workspaceId)),
          tx
            .select()
            .from(affiliatePartners)
            .where(eq(affiliatePartners.workspaceId, workspaceId)),
        ]);

      const partnersById = new Map(allPartners.map((p) => [p.id, p]));

      for (const partnerId of impactedPartnerIds) {
        const partner = partnersById.get(partnerId);
        if (!partner) continue;

        const partnerAssetIds = new Set(
          allPartnerAssets
            .filter((a) => a.affiliatePartnerId === partnerId)
            .map((a) => a.id),
        );

        const openDrifts = allWorkspaceDrifts.filter(
          (d) =>
            d.affiliatePartnerId === partnerId &&
            (d.status === DriftStatus.OPEN ||
              d.status === DriftStatus.REMEDIATION_SENT),
        ).length;

        const recentOpenFindings = allWorkspaceFindings.filter((f) => {
          if (!partnerAssetIds.has(f.assetId)) return false;
          if (f.status !== FindingStatus.OPEN) return false;
          const createdMs = new Date(f.createdAt).getTime();
          return Number.isNaN(createdMs) || createdMs >= thirtyDaysAgoMs;
        });

        const crit30d = recentOpenFindings.filter(
          (f) => f.severity === Severity.CRITICAL,
        ).length;
        const high30d = recentOpenFindings.filter(
          (f) => f.severity === Severity.HIGH,
        ).length;

        const health = computePartnerHealthScore({
          openDriftCount: openDrifts,
          crit30d,
          high30d,
          hasCloaking: partner.hasCloakingFlag,
        });

        await tx
          .update(affiliatePartners)
          .set({
            activeDriftCount: openDrifts,
            complianceScore: health.complianceScore,
            riskRating: health.riskRating,
            updatedAt: nowIso,
          })
          .where(
            and(
              eq(affiliatePartners.workspaceId, workspaceId),
              eq(affiliatePartners.id, partnerId),
            ),
          );
      }
    }

    // 4. Append summary cascade audit event
    const cascadeAudit = await appendAuditEvent(tx, workspaceId, {
      eventType: AuditEventType.RATE_CARD_CASCADE_TRIGGERED,
      actorName: actor.name,
      actorRole: actor.role,
      entityType: 'RATE_CARD',
      entityId: rateCardId,
      summary: `Blast Radius Cascade for ${nextRow.productName} v${nextRow.version}: ${flaggedAssetIds.length} asset(s) flagged (${createdDriftEventIds.length} live drift ticket(s))`,
      payload: {
        rateCardId,
        version: nextRow.version,
        flaggedAssetIds,
        createdDriftEventIds,
        impactedPartnerIds: Array.from(impactedPartnerIds),
      },
      createdAt: nowIso,
    });

    const affectedAssets = impacts.map((i) => i.affectedItem);
    const affiliateAffectedCount = affectedAssets.filter(
      (a) => a.affiliatePartnerId !== null,
    ).length;
    const ownedAffectedCount = affectedAssets.length - affiliateAffectedCount;

    return {
      rateCardId: nextRow.id,
      product: nextRow.product as Product,
      productName: nextRow.productName,
      currentVersion: currentRow.version,
      nextVersion: nextRow.version,
      changes,
      affectedCount: affectedAssets.length,
      ownedAffectedCount,
      affiliateAffectedCount,
      affectedAssets,
      updatedRateCard: mapRateCardRowToDTO(nextRow),
      flaggedAssetIds,
      createdDriftEventIds,
      auditEventId: cascadeAudit.id,
      executedAt: nowIso,
    };
  });
}
