import { Product } from '@/lib/domain/enums';

// ============================================================================
// ClearPath Review — Live Rate-Card Disclosure Interpolation
// Pure helper that dynamically synchronizes rate-bearing disclosure snippets
// (APR ranges, min/base rates, intro offers, fees, amortized monthly payments)
// with the workspace's active Live Rate Cards while leaving non-rate statutory
// disclosures (NMLS, Equal Housing, TCPA, FTC) verbatim untouched.
// ============================================================================

export interface RateCardInterpolationInput {
  product: Product | string;
  minApr: number | null;
  maxApr: number | null;
  baseRate?: number | null;
  introApr?: number | null;
  introMonths?: number | null;
  originationFeeMinPct?: number | null;
  originationFeeMaxPct?: number | null;
  annualFee?: number | null;
  repLoanAmount?: number | null;
  repTermMonths?: number | null;
  repMonthlyPayment?: number | null;
  version?: number;
  updatedAt?: string;
}

export interface DisclosureInterpolationInput {
  id?: string;
  product: Product | 'ALL' | string;
  body: string;
  requiredTokens?: string[];
}

export type InterpolatedDisclosure<T extends DisclosureInterpolationInput> =
  T & {
    rateCardVersion?: number;
  };

interface BodyInterpolationResult {
  body: string;
  matchedRateTerms: boolean;
  tokenReplacements: Map<string, string>;
}

/**
 * Standard fixed-rate monthly payment amortization formula:
 *   M = P * r / (1 - (1 + r)^-n), where r = (annualRatePct / 100) / 12.
 */
export function computeAmortizedMonthlyPayment(
  principal: number,
  annualRatePct: number,
  termMonths: number,
): number {
  if (
    !Number.isFinite(principal) ||
    !Number.isFinite(annualRatePct) ||
    !Number.isFinite(termMonths) ||
    principal <= 0 ||
    termMonths <= 0
  ) {
    return 0;
  }

  const monthlyRate = annualRatePct / 100 / 12;
  if (monthlyRate <= 0) {
    return Number((principal / termMonths).toFixed(2));
  }

  const payment =
    (principal * monthlyRate) / (1 - Math.pow(1 + monthlyRate, -termMonths));
  return Number(payment.toFixed(2));
}

function formatAprPct(value: number): string {
  return `${value.toFixed(2)}%`;
}

function formatCompactPct(value: number): string {
  return `${Number(value.toFixed(2))}%`;
}

function formatCurrencyUsd(value: number): string {
  return `$${value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatWholeOrCentsUsd(value: number): string {
  if (Number.isInteger(value)) {
    return `$${value.toLocaleString('en-US')}`;
  }
  return formatCurrencyUsd(value);
}

function isExcludedSecondaryAprContext(text: string, offset: number): boolean {
  const prefix = text.slice(Math.max(0, offset - 32), offset);
  return /\b(?:cash\s+advance|penalty)\s*(?:variable\s+|fixed\s+)?(?:APR)?\s*:?\s*$/i.test(
    prefix,
  );
}

function extractLastPrincipal(segment: string): number | null {
  const candidates: Array<{ index: number; amount: number }> = [];

  // Full dollar amounts >= $1,000 (e.g., $10,000, $20,000, $325,000)
  const fullAmountRegex = /\$(\d{1,3}(?:,\d{3})+|\d{4,7})(?:\.\d{2})?/g;
  let match: RegExpExecArray | null;
  while ((match = fullAmountRegex.exec(segment)) !== null) {
    const after = segment.slice(
      match.index + match[0].length,
      match.index + match[0].length + 24,
    );
    if (
      /^\s*(?:\/\s*(?:mo|month|qtr|quarter|yr)|per\s+month|cash\s+bonus|bonus|annual\s+fee)/i.test(
        after,
      )
    ) {
      continue;
    }

    const before = segment.slice(Math.max(0, match.index - 28), match.index);
    if (/\bmonthly\s+(?:P&I\s+)?payments?\s+of\s*$/i.test(before)) {
      continue;
    }

    const rawNum = match[1];
    if (!rawNum) continue;
    const val = parseFloat(rawNum.replace(/,/g, ''));
    if (Number.isFinite(val) && val >= 1000) {
      candidates.push({ index: match.index, amount: val });
    }
  }

  // Shorthand k-amounts (e.g., $10k, $20k, $325k)
  const shorthandRegex = /\$(\d{1,4}(?:\.\d+)?)\s*k\b/gi;
  let shortMatch: RegExpExecArray | null;
  while ((shortMatch = shorthandRegex.exec(segment)) !== null) {
    const rawNum = shortMatch[1];
    if (!rawNum) continue;
    const val = parseFloat(rawNum) * 1000;
    if (Number.isFinite(val) && val >= 1000) {
      candidates.push({ index: shortMatch.index, amount: val });
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.index - b.index);
  const last = candidates[candidates.length - 1];
  return last ? last.amount : null;
}

function extractLastTermMonths(segment: string): number | null {
  const candidates: Array<{ index: number; months: number }> = [];

  const monthsRegex =
    /\b(\d{1,3})\s*(?:monthly\s+(?:P&I\s+)?payments?|months?|mos?|m)\b/gi;
  let m: RegExpExecArray | null;
  while ((m = monthsRegex.exec(segment)) !== null) {
    // Guard against currency shorthand like "$10m"
    if (m.index > 0 && segment[m.index - 1] === '$') {
      continue;
    }
    const rawNum = m[1];
    if (!rawNum) continue;
    const val = parseInt(rawNum, 10);
    if (Number.isFinite(val) && val > 0 && val <= 480) {
      candidates.push({ index: m.index, months: val });
    }
  }

  const yearsRegex = /\b(\d{1,2})[- ]?(?:year|yr)s?\b/gi;
  let y: RegExpExecArray | null;
  while ((y = yearsRegex.exec(segment)) !== null) {
    const rawNum = y[1];
    if (!rawNum) continue;
    const val = parseInt(rawNum, 10);
    if (Number.isFinite(val) && val >= 1 && val <= 40) {
      candidates.push({ index: y.index, months: val * 12 });
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.index - b.index);
  const last = candidates[candidates.length - 1];
  return last ? last.months : null;
}

function resolveMonthlyPayment(
  principal: number | null,
  termMonths: number | null,
  activeRateCard: RateCardInterpolationInput,
): number | null {
  const effectivePrincipal = principal ?? activeRateCard.repLoanAmount ?? null;
  const effectiveTerm = termMonths ?? activeRateCard.repTermMonths ?? null;

  const isMortgage = activeRateCard.product === Product.MORTGAGE_PREQUAL;
  const exactRateForAmortization = isMortgage
    ? (activeRateCard.baseRate ?? null)
    : (activeRateCard.minApr ?? null);

  const matchesRateCardExample =
    effectivePrincipal !== null &&
    effectiveTerm !== null &&
    activeRateCard.repLoanAmount != null &&
    activeRateCard.repTermMonths != null &&
    Math.abs(effectivePrincipal - activeRateCard.repLoanAmount) < 0.01 &&
    effectiveTerm === activeRateCard.repTermMonths;

  if (
    effectivePrincipal !== null &&
    effectivePrincipal > 0 &&
    effectiveTerm !== null &&
    effectiveTerm > 0 &&
    exactRateForAmortization !== null
  ) {
    return computeAmortizedMonthlyPayment(
      effectivePrincipal,
      exactRateForAmortization,
      effectiveTerm,
    );
  }

  if (
    matchesRateCardExample &&
    activeRateCard.repMonthlyPayment != null &&
    activeRateCard.repMonthlyPayment > 0
  ) {
    return Number(activeRateCard.repMonthlyPayment.toFixed(2));
  }

  const fallbackRate = activeRateCard.minApr ?? activeRateCard.baseRate ?? null;
  if (
    effectivePrincipal !== null &&
    effectivePrincipal > 0 &&
    effectiveTerm !== null &&
    effectiveTerm > 0 &&
    fallbackRate !== null
  ) {
    return computeAmortizedMonthlyPayment(
      effectivePrincipal,
      fallbackRate,
      effectiveTerm,
    );
  }

  if (
    activeRateCard.repMonthlyPayment != null &&
    activeRateCard.repMonthlyPayment > 0
  ) {
    return Number(activeRateCard.repMonthlyPayment.toFixed(2));
  }

  return null;
}

function recordTokenReplacement(
  map: Map<string, string>,
  from: string,
  to: string,
): void {
  const key = from.toLowerCase();
  if (!map.has(key)) {
    map.set(key, to);
  }
}

function interpolateBodyInternal(
  disclosure: DisclosureInterpolationInput,
  activeRateCard: RateCardInterpolationInput | null | undefined,
): BodyInterpolationResult {
  const tokenReplacements = new Map<string, string>();

  if (
    !activeRateCard ||
    disclosure.product === 'ALL' ||
    disclosure.product !== activeRateCard.product
  ) {
    return {
      body: disclosure.body,
      matchedRateTerms: false,
      tokenReplacements,
    };
  }

  let body = disclosure.body;
  let matchedRateTerms = false;

  // 1. Credit card introductory APR & duration (e.g., "0% Intro APR for 15 months")
  if (activeRateCard.introApr != null || activeRateCard.introMonths != null) {
    body = body.replace(
      /\b(\d{1,2}(?:\.\d{1,2})?)%(\s+intro(?:ductory)?\s+(?:APR|Annual\s+Percentage\s+Rate))(\s+(?:for\s+)?)(\d{1,2})(\s*(?:months?|mos?))\b/gi,
      (
        _full: string,
        oldApr: string,
        introLabel: string,
        forJoiner: string,
        oldMonths: string,
        monthsUnit: string,
      ) => {
        matchedRateTerms = true;
        const newApr =
          activeRateCard.introApr != null
            ? formatCompactPct(activeRateCard.introApr)
            : `${oldApr}%`;
        const newMonths =
          activeRateCard.introMonths != null
            ? String(activeRateCard.introMonths)
            : oldMonths;

        recordTokenReplacement(
          tokenReplacements,
          `${oldApr}%${introLabel}`,
          `${newApr}${introLabel}`,
        );
        recordTokenReplacement(
          tokenReplacements,
          `${oldMonths}${monthsUnit}`,
          `${newMonths}${monthsUnit}`,
        );

        return `${newApr}${introLabel}${forJoiner}${newMonths}${monthsUnit}`;
      },
    );

    if (activeRateCard.introApr != null) {
      const targetIntroApr = formatCompactPct(activeRateCard.introApr);
      body = body.replace(
        /\b(\d{1,2}(?:\.\d{1,2})?)%(\s+intro(?:ductory)?\s+(?:APR|Annual\s+Percentage\s+Rate))\b/gi,
        (_full: string, oldApr: string, introLabel: string) => {
          matchedRateTerms = true;
          recordTokenReplacement(
            tokenReplacements,
            `${oldApr}%${introLabel}`,
            `${targetIntroApr}${introLabel}`,
          );
          return `${targetIntroApr}${introLabel}`;
        },
      );
    }
  }

  // 2. APR Ranges (e.g., "7.49%–24.99% APR", "variable APR of 19.99%–28.99%", "Variable Purchase APR: 19.99%–28.99%")
  if (activeRateCard.minApr != null && activeRateCard.maxApr != null) {
    const newMin = formatAprPct(activeRateCard.minApr);
    const newMax = formatAprPct(activeRateCard.maxApr);

    body = body.replace(
      /\b(\d{1,2}(?:\.\d{1,2})?)\s*%(\s*(?:[–—-]|\bto\b)\s*)(\d{1,2}(?:\.\d{1,2})?)\s*%(\s*(?:variable\s+|fixed\s+)?(?:purchase\s+)?(?:APR|Annual\s+Percentage\s+Rate))\b/gi,
      (
        full: string,
        oldMin: string,
        separator: string,
        oldMax: string,
        suffix: string,
        offset: number,
        source: string,
      ) => {
        if (isExcludedSecondaryAprContext(source, offset)) {
          return full;
        }
        matchedRateTerms = true;
        recordTokenReplacement(tokenReplacements, `${oldMin}%`, newMin);
        recordTokenReplacement(tokenReplacements, `${oldMax}%`, newMax);
        return `${newMin}${separator}${newMax}${suffix}`;
      },
    );

    body = body.replace(
      /(\b(?:variable\s+|fixed\s+)?(?:purchase\s+)?(?:APR|Annual\s+Percentage\s+Rate)\s*(?::|of|from)\s*)(\d{1,2}(?:\.\d{1,2})?)\s*%(\s*(?:[–—-]|\bto\b)\s*)(\d{1,2}(?:\.\d{1,2})?)\s*%/gi,
      (
        full: string,
        prefix: string,
        oldMin: string,
        separator: string,
        oldMax: string,
        offset: number,
        source: string,
      ) => {
        if (isExcludedSecondaryAprContext(source, offset)) {
          return full;
        }
        matchedRateTerms = true;
        recordTokenReplacement(tokenReplacements, `${oldMin}%`, newMin);
        recordTokenReplacement(tokenReplacements, `${oldMax}%`, newMax);
        return `${prefix}${newMin}${separator}${newMax}`;
      },
    );
  }

  // 3. Base interest rate (e.g., Mortgage "5.75% interest rate")
  if (activeRateCard.baseRate != null) {
    const newBase = formatAprPct(activeRateCard.baseRate);

    body = body.replace(
      /\b(\d{1,2}(?:\.\d{1,2})?)\s*%(\s+(?:fixed\s+)?interest\s+rate)\b/gi,
      (_full: string, oldRate: string, suffix: string) => {
        matchedRateTerms = true;
        recordTokenReplacement(tokenReplacements, `${oldRate}%`, newBase);
        return `${newBase}${suffix}`;
      },
    );

    body = body.replace(
      /(\b(?:fixed\s+)?interest\s+rate\s*(?::|of|at)\s*)(\d{1,2}(?:\.\d{1,2})?)\s*%/gi,
      (_full: string, prefix: string, oldRate: string) => {
        matchedRateTerms = true;
        recordTokenReplacement(tokenReplacements, `${oldRate}%`, newBase);
        return `${prefix}${newBase}`;
      },
    );
  }

  // 4. Single APR references (e.g., "at 7.49% APR", "(5.92% APR)"), skipping range bounds, intro offers, and Cash Advance / Penalty APRs
  if (activeRateCard.minApr != null) {
    const newMin = formatAprPct(activeRateCard.minApr);

    body = body.replace(
      /\b(\d{1,2}(?:\.\d{1,2})?)\s*%(\s+(?:fixed\s+|variable\s+)?(?:APR|Annual\s+Percentage\s+Rate))\b/gi,
      (
        full: string,
        oldApr: string,
        suffix: string,
        offset: number,
        source: string,
      ) => {
        const before = source.slice(Math.max(0, offset - 16), offset);
        if (/%\s*(?:[–—-]|\bto\s*)\s*$/i.test(before)) {
          return full;
        }
        if (isExcludedSecondaryAprContext(source, offset)) {
          return full;
        }
        const after = source.slice(
          offset + full.length,
          offset + full.length + 28,
        );
        if (
          activeRateCard.introApr != null &&
          /^\s+for\s+\d{1,2}\s*(?:months?|mos?)\b/i.test(after)
        ) {
          return full;
        }

        matchedRateTerms = true;
        recordTokenReplacement(
          tokenReplacements,
          `${oldApr}%${suffix}`,
          `${newMin}${suffix}`,
        );
        recordTokenReplacement(tokenReplacements, `${oldApr}%`, newMin);
        return `${newMin}${suffix}`;
      },
    );

    body = body.replace(
      /(\b(?:fixed\s+|variable\s+)?(?:APR|Annual\s+Percentage\s+Rate)\s*(?::|of|from|as\s+low\s+as|starting\s+at)\s*)(\d{1,2}(?:\.\d{1,2})?)\s*%/gi,
      (
        full: string,
        prefix: string,
        oldApr: string,
        offset: number,
        source: string,
      ) => {
        if (isExcludedSecondaryAprContext(source, offset)) {
          return full;
        }
        const after = source.slice(
          offset + full.length,
          offset + full.length + 16,
        );
        if (/^\s*(?:[–—-]|\bto\b)\s*\d/i.test(after)) {
          return full;
        }

        matchedRateTerms = true;
        recordTokenReplacement(tokenReplacements, `${oldApr}%`, newMin);
        return `${prefix}${newMin}`;
      },
    );
  }

  // 5. Origination fee ranges (e.g., "Origination fees between 1% and 6%")
  if (
    activeRateCard.originationFeeMinPct != null &&
    activeRateCard.originationFeeMaxPct != null
  ) {
    const newFeeMin = formatCompactPct(activeRateCard.originationFeeMinPct);
    const newFeeMax = formatCompactPct(activeRateCard.originationFeeMaxPct);

    body = body.replace(
      /(\borigination\s+fees?\s+(?:of|between|from)\s+)(\d+(?:\.\d+)?)\s*%(\s*(?:[–—-]|\band\b|\bto\b)\s*)(\d+(?:\.\d+)?)\s*%/gi,
      (
        _full: string,
        prefix: string,
        oldMin: string,
        separator: string,
        oldMax: string,
      ) => {
        matchedRateTerms = true;
        recordTokenReplacement(tokenReplacements, `${oldMin}%`, newFeeMin);
        recordTokenReplacement(tokenReplacements, `${oldMax}%`, newFeeMax);
        return `${prefix}${newFeeMin}${separator}${newFeeMax}`;
      },
    );

    body = body.replace(
      /\b(\d+(?:\.\d+)?)\s*%(\s*(?:[–—-]|\bto\b)\s*)(\d+(?:\.\d+)?)\s*%(\s+origination\s+fees?)\b/gi,
      (
        _full: string,
        oldMin: string,
        separator: string,
        oldMax: string,
        suffix: string,
      ) => {
        matchedRateTerms = true;
        recordTokenReplacement(tokenReplacements, `${oldMin}%`, newFeeMin);
        recordTokenReplacement(tokenReplacements, `${oldMax}%`, newFeeMax);
        return `${newFeeMin}${separator}${newFeeMax}${suffix}`;
      },
    );
  }

  // 6. Annual fee (e.g., "$0 annual fee", "Annual Fee: $0")
  if (activeRateCard.annualFee != null) {
    const newAnnualFee = formatWholeOrCentsUsd(activeRateCard.annualFee);

    body = body.replace(
      /\$(\d[\d,]*(?:\.\d{2})?)(\s+annual\s+fee)\b/gi,
      (_full: string, oldFee: string, suffix: string) => {
        matchedRateTerms = true;
        recordTokenReplacement(
          tokenReplacements,
          `$${oldFee}${suffix}`,
          `${newAnnualFee}${suffix}`,
        );
        return `${newAnnualFee}${suffix}`;
      },
    );

    body = body.replace(
      /(\bannual\s+fee\s*(?::|of)\s*)\$(\d[\d,]*(?:\.\d{2})?)/gi,
      (_full: string, prefix: string, oldFee: string) => {
        matchedRateTerms = true;
        recordTokenReplacement(
          tokenReplacements,
          `${prefix}$${oldFee}`,
          `${prefix}${newAnnualFee}`,
        );
        return `${prefix}${newAnnualFee}`;
      },
    );
  }

  // 7. Closed-end representative monthly payment (skip open-end credit cards)
  if (activeRateCard.product !== Product.CREDIT_CARD) {
    const computePaymentAtOffset = (
      source: string,
      beforeEnd: number,
      afterStart: number,
    ): number | null => {
      const beforeText = source.slice(0, beforeEnd);
      const afterText = source.slice(afterStart);
      const principal =
        extractLastPrincipal(beforeText) ?? extractLastPrincipal(afterText);
      const termMonths =
        extractLastTermMonths(beforeText) ?? extractLastTermMonths(afterText);
      return resolveMonthlyPayment(principal, termMonths, activeRateCard);
    };

    body = body.replace(
      /(\bmonthly\s+(?:P&I\s+)?payments?\s+of\s+)\$(\d[\d,]*(?:\.\d{2})?)/gi,
      (
        full: string,
        prefix: string,
        oldPayment: string,
        offset: number,
        source: string,
      ) => {
        const payment = computePaymentAtOffset(
          source,
          offset + prefix.length,
          offset + full.length,
        );
        if (payment === null) {
          return full;
        }
        matchedRateTerms = true;
        const formatted = formatCurrencyUsd(payment);
        recordTokenReplacement(tokenReplacements, `$${oldPayment}`, formatted);
        return `${prefix}${formatted}`;
      },
    );

    body = body.replace(
      /\$(\d[\d,]*(?:\.\d{2})?)(\s*\/\s*(?:mo|month)\b|\s+per\s+month\b)/gi,
      (
        full: string,
        oldPayment: string,
        suffix: string,
        offset: number,
        source: string,
      ) => {
        const payment = computePaymentAtOffset(
          source,
          offset,
          offset + full.length,
        );
        if (payment === null) {
          return full;
        }
        matchedRateTerms = true;
        const formatted = formatCurrencyUsd(payment);
        recordTokenReplacement(tokenReplacements, `$${oldPayment}`, formatted);
        return `${formatted}${suffix}`;
      },
    );
  }

  return {
    body,
    matchedRateTerms,
    tokenReplacements,
  };
}

function interpolateRequiredTokens(
  tokens: readonly string[],
  replacements: Map<string, string>,
): string[] {
  if (replacements.size === 0) {
    return [...tokens];
  }

  return tokens.map((token) => {
    const exact = replacements.get(token.toLowerCase());
    if (exact !== undefined) {
      return exact;
    }
    return token;
  });
}

/**
 * Pure helper that interpolates a single disclosure's body against the active
 * Rate Card for its product. Non-rate disclosures and mismatched products are
 * returned verbatim.
 */
export function interpolateDisclosureBody(
  disclosure: DisclosureInterpolationInput,
  activeRateCard: RateCardInterpolationInput | null | undefined,
): string {
  return interpolateBodyInternal(disclosure, activeRateCard).body;
}

/**
 * Interpolates a single disclosure object (body + requiredTokens) against its
 * matching active Rate Card and attaches `rateCardVersion` when rate-bearing
 * terms were synced.
 */
export function interpolateDisclosureWithRateCard<
  T extends DisclosureInterpolationInput,
>(
  disclosure: T,
  activeRateCard: RateCardInterpolationInput | null | undefined,
): InterpolatedDisclosure<T> {
  const result = interpolateBodyInternal(disclosure, activeRateCard);

  if (!result.matchedRateTerms || !activeRateCard) {
    return disclosure;
  }

  const nextRequiredTokens = disclosure.requiredTokens
    ? interpolateRequiredTokens(
        disclosure.requiredTokens,
        result.tokenReplacements,
      )
    : undefined;

  return {
    ...disclosure,
    body: result.body,
    ...(nextRequiredTokens !== undefined
      ? { requiredTokens: nextRequiredTokens }
      : {}),
    ...(activeRateCard.version !== undefined
      ? { rateCardVersion: activeRateCard.version }
      : {}),
  };
}

/**
 * Batch helper that maps workspace disclosures against active Rate Cards
 * matched strictly by `product` (never cross-contaminating products and
 * leaving `ALL` or non-rate disclosures verbatim untouched).
 */
export function interpolateDisclosuresWithRateCards<
  T extends DisclosureInterpolationInput,
>(
  disclosures: readonly T[],
  rateCards: readonly RateCardInterpolationInput[],
): Array<InterpolatedDisclosure<T>> {
  const activeByProduct = new Map<string, RateCardInterpolationInput>();

  for (const rc of rateCards) {
    const existing = activeByProduct.get(rc.product);
    if (!existing) {
      activeByProduct.set(rc.product, rc);
      continue;
    }
    const existingVer = existing.version ?? 0;
    const candidateVer = rc.version ?? 0;
    if (candidateVer >= existingVer) {
      activeByProduct.set(rc.product, rc);
    }
  }

  return disclosures.map((disclosure) => {
    if (disclosure.product === 'ALL') {
      return disclosure;
    }
    const activeRateCard = activeByProduct.get(disclosure.product);
    return interpolateDisclosureWithRateCard(disclosure, activeRateCard);
  });
}
