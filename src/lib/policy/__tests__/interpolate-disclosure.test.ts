import { describe, expect, it } from 'vitest';
import { buildClearPathSeed } from '@/lib/db/seed-data';
import { Product } from '@/lib/domain/enums';
import {
  computeAmortizedMonthlyPayment,
  interpolateDisclosureBody,
  interpolateDisclosuresWithRateCards,
  interpolateDisclosureWithRateCard,
  type DisclosureInterpolationInput,
  type RateCardInterpolationInput,
} from '@/lib/policy/interpolate-disclosure';

const PL_RATE_CARD_V4: RateCardInterpolationInput = {
  product: Product.PERSONAL_LOAN,
  minApr: 7.49,
  maxApr: 24.99,
  baseRate: null,
  introApr: null,
  introMonths: null,
  originationFeeMinPct: 1.0,
  originationFeeMaxPct: 6.0,
  annualFee: 0,
  repLoanAmount: 20000,
  repTermMonths: 60,
  repMonthlyPayment: 400.66,
  version: 4,
};

const PL_RATE_CARD_V5: RateCardInterpolationInput = {
  ...PL_RATE_CARD_V4,
  minApr: 7.99,
  repMonthlyPayment: 405.43,
  version: 5,
};

const CC_RATE_CARD_V3: RateCardInterpolationInput = {
  product: Product.CREDIT_CARD,
  minApr: 19.99,
  maxApr: 28.99,
  baseRate: null,
  introApr: 0,
  introMonths: 15,
  originationFeeMinPct: 0,
  originationFeeMaxPct: 0,
  annualFee: 0,
  repLoanAmount: null,
  repTermMonths: null,
  repMonthlyPayment: null,
  version: 3,
};

const CC_RATE_CARD_V4: RateCardInterpolationInput = {
  ...CC_RATE_CARD_V3,
  minApr: 21.49,
  maxApr: 29.99,
  introApr: 1.99,
  introMonths: 12,
  annualFee: 95,
  version: 4,
};

const MTG_RATE_CARD_V5: RateCardInterpolationInput = {
  product: Product.MORTGAGE_PREQUAL,
  minApr: 5.92,
  maxApr: 6.85,
  baseRate: 5.75,
  introApr: null,
  introMonths: null,
  originationFeeMinPct: 0,
  originationFeeMaxPct: 1.0,
  annualFee: 0,
  repLoanAmount: 325000,
  repTermMonths: 360,
  repMonthlyPayment: 1896.61,
  version: 5,
};

const MTG_RATE_CARD_V6: RateCardInterpolationInput = {
  ...MTG_RATE_CARD_V5,
  baseRate: 6.25,
  minApr: 6.42,
  maxApr: 7.15,
  repMonthlyPayment: 2001.08,
  version: 6,
};

describe('computeAmortizedMonthlyPayment', () => {
  it('computes exact standard monthly payments for Personal Loans and Mortgages', () => {
    expect(computeAmortizedMonthlyPayment(20000, 7.49, 60)).toBe(400.66);
    expect(computeAmortizedMonthlyPayment(20000, 7.99, 60)).toBe(405.43);
    expect(computeAmortizedMonthlyPayment(10000, 7.49, 60)).toBe(200.33);
    expect(computeAmortizedMonthlyPayment(10000, 7.99, 60)).toBe(202.72);
    expect(computeAmortizedMonthlyPayment(325000, 5.75, 360)).toBe(1896.61);
    expect(computeAmortizedMonthlyPayment(325000, 6.25, 360)).toBe(2001.08);
    expect(computeAmortizedMonthlyPayment(400000, 6.25, 360)).toBe(2462.87);
  });

  it('handles 0% interest and invalid bounds safely', () => {
    expect(computeAmortizedMonthlyPayment(12000, 0, 12)).toBe(1000);
    expect(computeAmortizedMonthlyPayment(0, 7.99, 60)).toBe(0);
    expect(computeAmortizedMonthlyPayment(20000, 7.99, 0)).toBe(0);
  });
});

describe('Personal Loan disclosure interpolation (v4 -> v5)', () => {
  const discPlRange: DisclosureInterpolationInput = {
    id: 'DISC-PL-RANGE',
    product: Product.PERSONAL_LOAN,
    body: 'Fixed-rate personal loans from 7.49%–24.99% APR. Lowest rates require excellent creditworthiness and autopay enrollment. Checking your rate uses a soft credit pull that will not affect your credit score; formal application requires a hard credit inquiry.',
    requiredTokens: [
      '7.49%',
      '24.99%',
      'APR',
      'soft credit pull',
      'hard credit inquiry',
    ],
  };

  const discPlOrigFee: DisclosureInterpolationInput = {
    id: 'DISC-PL-ORIG-FEE',
    product: Product.PERSONAL_LOAN,
    body: 'Origination fees between 1% and 6% of the loan amount apply and are deducted from loan proceeds at funding. Example: A $20,000 loan at 7.49% APR for 60 months has 60 monthly payments of $400.66.',
    requiredTokens: [
      'Origination fees',
      '1%',
      '6%',
      'deducted from loan proceeds',
      '$400.66',
    ],
  };

  it('updates APR range 7.49% -> 7.99% without clobbering upper bound 24.99%', () => {
    const updated = interpolateDisclosureWithRateCard(
      discPlRange,
      PL_RATE_CARD_V5,
    );

    expect(updated.body).toBe(
      'Fixed-rate personal loans from 7.99%–24.99% APR. Lowest rates require excellent creditworthiness and autopay enrollment. Checking your rate uses a soft credit pull that will not affect your credit score; formal application requires a hard credit inquiry.',
    );
    expect(updated.requiredTokens).toEqual([
      '7.99%',
      '24.99%',
      'APR',
      'soft credit pull',
      'hard credit inquiry',
    ]);
    expect(updated.rateCardVersion).toBe(5);
  });

  it('updates $20,000 / 60m Personal Loan disclosure from 7.49% / $400.66 to 7.99% / $405.43', () => {
    const updated = interpolateDisclosureWithRateCard(
      discPlOrigFee,
      PL_RATE_CARD_V5,
    );

    expect(updated.body).toBe(
      'Origination fees between 1% and 6% of the loan amount apply and are deducted from loan proceeds at funding. Example: A $20,000 loan at 7.99% APR for 60 months has 60 monthly payments of $405.43.',
    );
    expect(updated.requiredTokens).toEqual([
      'Origination fees',
      '1%',
      '6%',
      'deducted from loan proceeds',
      '$405.43',
    ]);
    expect(updated.rateCardVersion).toBe(5);
  });

  it('recomputes $10,000 / 60m amortized monthly payment ($200.33 -> $202.72) when Rate Card repLoanAmount is $20,000', () => {
    const tenKDisclosure: DisclosureInterpolationInput = {
      id: 'DISC-PL-10K',
      product: Product.PERSONAL_LOAN,
      body: 'Example: A $10,000 loan at 7.49% APR for 60 months has 60 monthly payments of $200.33.',
    };

    const result = interpolateDisclosureBody(tenKDisclosure, PL_RATE_CARD_V5);
    expect(result).toBe(
      'Example: A $10,000 loan at 7.99% APR for 60 months has 60 monthly payments of $202.72.',
    );

    const shorthandDisclosure: DisclosureInterpolationInput = {
      id: 'DISC-PL-10K-SHORT',
      product: Product.PERSONAL_LOAN,
      body: 'Rep example ($10k / 60m at 7.49% APR): $200.33/mo.',
    };
    expect(interpolateDisclosureBody(shorthandDisclosure, PL_RATE_CARD_V5)).toBe(
      'Rep example ($10k / 60m at 7.99% APR): $202.72/mo.',
    );
  });

  it('handles disclosures containing both $10,000 and $20,000 examples independently', () => {
    const dualDisclosure: DisclosureInterpolationInput = {
      product: Product.PERSONAL_LOAN,
      body: 'At 7.49% APR for 60 months, a $10,000 loan is $200.33/mo and a $20,000 loan is $400.66/mo.',
    };

    expect(interpolateDisclosureBody(dualDisclosure, PL_RATE_CARD_V5)).toBe(
      'At 7.99% APR for 60 months, a $10,000 loan is $202.72/mo and a $20,000 loan is $405.43/mo.',
    );
  });

  it('recomputes monthly payment accurately even when repMonthlyPayment is null on the active Rate Card', () => {
    const rateCardWithoutRepPmt: RateCardInterpolationInput = {
      ...PL_RATE_CARD_V5,
      repMonthlyPayment: null,
    };

    const result = interpolateDisclosureBody(
      discPlOrigFee,
      rateCardWithoutRepPmt,
    );
    expect(result).toContain('7.99% APR');
    expect(result).toContain('$405.43');
  });

  it('updates origination fee percentages when origination fee range changes', () => {
    const updatedOrigCard: RateCardInterpolationInput = {
      ...PL_RATE_CARD_V5,
      originationFeeMinPct: 2.0,
      originationFeeMaxPct: 7.5,
    };

    const updated = interpolateDisclosureWithRateCard(
      discPlOrigFee,
      updatedOrigCard,
    );
    expect(updated.body).toContain('Origination fees between 2% and 7.5%');
    expect(updated.requiredTokens).toContain('2%');
    expect(updated.requiredTokens).toContain('7.5%');
  });
});

describe('Mortgage & Credit Card interpolation without product cross-contamination', () => {
  const discMtgEscrow: DisclosureInterpolationInput = {
    id: 'DISC-MTG-ESCROW',
    product: Product.MORTGAGE_PREQUAL,
    body: '30-year fixed purchase example: $325,000 loan (20% down), 5.75% interest rate (5.92% APR), 360 monthly P&I payments of $1,896.61. Taxes and insurance are not included; actual payment obligation will be greater.',
    requiredTokens: [
      '5.75%',
      '5.92% APR',
      '$1,896.61',
      'Taxes and insurance are not included',
    ],
  };

  const discCcIntro: DisclosureInterpolationInput = {
    id: 'DISC-CC-INTRO',
    product: Product.CREDIT_CARD,
    body: '0% Intro APR for 15 months on purchases from account opening; after that, a variable APR of 19.99%–28.99% applies based on creditworthiness. $0 annual fee. See Rates & Fees.',
    requiredTokens: [
      '0% Intro APR',
      '15 months',
      '19.99%',
      '28.99%',
      'variable APR',
      'Rates & Fees',
    ],
  };

  const discCcPricing: DisclosureInterpolationInput = {
    id: 'DISC-CC-PRICING',
    product: Product.CREDIT_CARD,
    body: 'Variable Purchase APR: 19.99%–28.99%. Annual Fee: $0. Balance Transfer Fee: 3% (min $5). Cash Advance APR: 29.99% variable. See full Schumer Box at clearpath.com/summit-rates-fees.',
    requiredTokens: ['19.99%', '28.99%', 'Annual Fee: $0', 'Schumer Box'],
  };

  it('updates Mortgage base rate, APR, and P&I payment while leaving down-payment percentage untouched', () => {
    const updated = interpolateDisclosureWithRateCard(
      discMtgEscrow,
      MTG_RATE_CARD_V6,
    );

    expect(updated.body).toBe(
      '30-year fixed purchase example: $325,000 loan (20% down), 6.25% interest rate (6.42% APR), 360 monthly P&I payments of $2,001.08. Taxes and insurance are not included; actual payment obligation will be greater.',
    );
    expect(updated.requiredTokens).toEqual([
      '6.25%',
      '6.42% APR',
      '$2,001.08',
      'Taxes and insurance are not included',
    ]);
    expect(updated.rateCardVersion).toBe(6);
  });

  it('recomputes Mortgage P&I payment for differing loan amounts using baseRate', () => {
    const fourHundredKMtg: DisclosureInterpolationInput = {
      product: Product.MORTGAGE_PREQUAL,
      body: '30-year fixed example: $400,000 loan, 5.75% interest rate (5.92% APR), 360 monthly P&I payments of $2,334.29.',
    };

    expect(interpolateDisclosureBody(fourHundredKMtg, MTG_RATE_CARD_V6)).toBe(
      '30-year fixed example: $400,000 loan, 6.25% interest rate (6.42% APR), 360 monthly P&I payments of $2,462.87.',
    );
  });

  it('updates Credit Card intro offer, variable purchase APR range, and annual fee without touching Cash Advance APR or Balance Transfer Fee', () => {
    const updatedIntro = interpolateDisclosureWithRateCard(
      discCcIntro,
      CC_RATE_CARD_V4,
    );
    expect(updatedIntro.body).toBe(
      '1.99% Intro APR for 12 months on purchases from account opening; after that, a variable APR of 21.49%–29.99% applies based on creditworthiness. $95 annual fee. See Rates & Fees.',
    );
    expect(updatedIntro.requiredTokens).toEqual([
      '1.99% Intro APR',
      '12 months',
      '21.49%',
      '29.99%',
      'variable APR',
      'Rates & Fees',
    ]);
    expect(updatedIntro.rateCardVersion).toBe(4);

    const updatedPricing = interpolateDisclosureWithRateCard(
      discCcPricing,
      CC_RATE_CARD_V4,
    );
    expect(updatedPricing.body).toBe(
      'Variable Purchase APR: 21.49%–29.99%. Annual Fee: $95. Balance Transfer Fee: 3% (min $5). Cash Advance APR: 29.99% variable. See full Schumer Box at clearpath.com/summit-rates-fees.',
    );
    expect(updatedPricing.requiredTokens).toEqual([
      '21.49%',
      '29.99%',
      'Annual Fee: $95',
      'Schumer Box',
    ]);
    expect(updatedPricing.rateCardVersion).toBe(4);
  });

  it('never cross-contaminates across mismatched products', () => {
    expect(interpolateDisclosureBody(discMtgEscrow, PL_RATE_CARD_V5)).toBe(
      discMtgEscrow.body,
    );
    expect(interpolateDisclosureBody(discCcIntro, PL_RATE_CARD_V5)).toBe(
      discCcIntro.body,
    );
    expect(interpolateDisclosureBody(discCcPricing, MTG_RATE_CARD_V6)).toBe(
      discCcPricing.body,
    );

    const batch = interpolateDisclosuresWithRateCards(
      [discMtgEscrow, discCcIntro, discCcPricing],
      [PL_RATE_CARD_V5, CC_RATE_CARD_V3, MTG_RATE_CARD_V5],
    );

    expect(batch[0]?.body).toBe(discMtgEscrow.body);
    expect(batch[0]?.rateCardVersion).toBe(5);
    expect(batch[1]?.body).toBe(discCcIntro.body);
    expect(batch[1]?.rateCardVersion).toBe(3);
    expect(batch[2]?.body).toBe(discCcPricing.body);
    expect(batch[2]?.rateCardVersion).toBe(3);
  });
});

describe('Non-rate disclosures remain verbatim untouched', () => {
  const nonRateDisclosures: DisclosureInterpolationInput[] = [
    {
      id: 'DISC-MTG-NMLS',
      product: Product.MORTGAGE_PREQUAL,
      body: 'ClearPath Financial, LLC · NMLS #194820 (nmlsconsumeraccess.org). Equal Housing Opportunity.',
      requiredTokens: ['NMLS #194820', 'Equal Housing Opportunity'],
    },
    {
      id: 'DISC-MTG-PREQUAL',
      product: Product.MORTGAGE_PREQUAL,
      body: 'Mortgage prequalification is an estimate based on self-reported info and a soft credit inquiry; it is not a commitment to lend, a Loan Estimate, or an underwritten preapproval. Final loan approval requires a formal application, hard credit pull, and full underwriting.',
      requiredTokens: [
        'not a commitment to lend',
        'soft credit inquiry',
        'formal application',
      ],
    },
    {
      id: 'DISC-AFF-FTC',
      product: 'ALL',
      body: 'Advertiser Disclosure: We receive compensation from ClearPath Financial and other featured partners when you click links or apply, which may influence placement on this page. Rates verified 12/2026.',
      requiredTokens: [
        'Advertiser Disclosure',
        'receive compensation',
        'ClearPath Financial',
      ],
    },
    {
      id: 'DISC-TCPA-SMS',
      product: Product.PERSONAL_LOAN,
      body: 'By opting in, you agree to receive automated marketing texts from ClearPath Financial. Reply STOP to opt out, HELP for help. Msg & data rates may apply.',
      requiredTokens: ['Reply STOP', 'Msg & data rates may apply'],
    },
    {
      id: 'DISC-HUD-EHO',
      product: 'ALL',
      body: 'Equal Housing Opportunity. ClearPath Financial, LLC does not discriminate on any prohibited basis under ECOA or the Fair Housing Act.',
      requiredTokens: ['Equal Housing Opportunity'],
    },
  ];

  it('preserves NMLS, Equal Housing, Mortgage Prequal, FTC Affiliate, and TCPA snippets verbatim with no rateCardVersion attached', () => {
    const results = interpolateDisclosuresWithRateCards(nonRateDisclosures, [
      PL_RATE_CARD_V5,
      CC_RATE_CARD_V4,
      MTG_RATE_CARD_V6,
    ]);

    expect(results).toHaveLength(nonRateDisclosures.length);
    for (let i = 0; i < nonRateDisclosures.length; i += 1) {
      const original = nonRateDisclosures[i];
      const result = results[i];
      expect(result?.body).toBe(original?.body);
      expect(result?.requiredTokens).toEqual(original?.requiredTokens);
      expect(result?.rateCardVersion).toBeUndefined();
    }
  });
});

describe('Full seeded ClearPath dataset batch interpolation', () => {
  it('interpolates all 8 seeded disclosures cleanly when Personal Loan Rate Card moves from v4 to v5', () => {
    const seed = buildClearPathSeed(new Date('2026-12-26T20:00:00.000Z'));

    const disclosures = seed.disclosures.map((d) => ({
      id: d.id,
      product: d.product,
      body: d.body,
      requiredTokens: JSON.parse(d.requiredTokensJson ?? '[]') as string[],
    }));

    const updatedRateCards: RateCardInterpolationInput[] = seed.rateCards.map(
      (rc) =>
        rc.id === 'RC-PL-FIXED'
          ? {
              product: rc.product,
              minApr: 7.99,
              maxApr: rc.maxApr ?? null,
              baseRate: rc.baseRate ?? null,
              introApr: rc.introApr ?? null,
              introMonths: rc.introMonths ?? null,
              originationFeeMinPct: rc.originationFeeMinPct ?? null,
              originationFeeMaxPct: rc.originationFeeMaxPct ?? null,
              annualFee: rc.annualFee ?? null,
              repLoanAmount: rc.repLoanAmount ?? null,
              repTermMonths: rc.repTermMonths ?? null,
              repMonthlyPayment: 405.43,
              version: 5,
            }
          : {
              product: rc.product,
              minApr: rc.minApr ?? null,
              maxApr: rc.maxApr ?? null,
              baseRate: rc.baseRate ?? null,
              introApr: rc.introApr ?? null,
              introMonths: rc.introMonths ?? null,
              originationFeeMinPct: rc.originationFeeMinPct ?? null,
              originationFeeMaxPct: rc.originationFeeMaxPct ?? null,
              annualFee: rc.annualFee ?? null,
              repLoanAmount: rc.repLoanAmount ?? null,
              repTermMonths: rc.repTermMonths ?? null,
              repMonthlyPayment: rc.repMonthlyPayment ?? null,
              version: rc.version,
            },
    );

    const interpolated = interpolateDisclosuresWithRateCards(
      disclosures,
      updatedRateCards,
    );
    const byId = new Map(interpolated.map((d) => [d.id, d]));

    // Personal Loan disclosures updated to v5
    expect(byId.get('DISC-PL-RANGE')?.body).toContain('7.99%–24.99% APR');
    expect(byId.get('DISC-PL-RANGE')?.body).not.toContain('7.49%');
    expect(byId.get('DISC-PL-RANGE')?.rateCardVersion).toBe(5);

    expect(byId.get('DISC-PL-ORIG-FEE')?.body).toContain('7.99% APR');
    expect(byId.get('DISC-PL-ORIG-FEE')?.body).toContain('$405.43');
    expect(byId.get('DISC-PL-ORIG-FEE')?.body).not.toContain('$400.66');
    expect(byId.get('DISC-PL-ORIG-FEE')?.rateCardVersion).toBe(5);

    // Credit Card & Mortgage rate disclosures unaffected by PL update
    expect(byId.get('DISC-CC-INTRO')?.body).toContain('19.99%–28.99%');
    expect(byId.get('DISC-CC-INTRO')?.rateCardVersion).toBe(3);

    expect(byId.get('DISC-CC-PRICING')?.body).toContain('19.99%–28.99%');
    expect(byId.get('DISC-CC-PRICING')?.body).toContain(
      'Cash Advance APR: 29.99% variable',
    );
    expect(byId.get('DISC-CC-PRICING')?.rateCardVersion).toBe(3);

    expect(byId.get('DISC-MTG-ESCROW')?.body).toContain('5.75% interest rate');
    expect(byId.get('DISC-MTG-ESCROW')?.body).toContain('(5.92% APR)');
    expect(byId.get('DISC-MTG-ESCROW')?.body).toContain('$1,896.61');
    expect(byId.get('DISC-MTG-ESCROW')?.rateCardVersion).toBe(5);

    // Non-rate disclosures strictly untouched
    expect(byId.get('DISC-MTG-PREQUAL')?.rateCardVersion).toBeUndefined();
    expect(byId.get('DISC-MTG-NMLS')?.body).toBe(
      'ClearPath Financial, LLC · NMLS #194820 (nmlsconsumeraccess.org). Equal Housing Opportunity.',
    );
    expect(byId.get('DISC-MTG-NMLS')?.rateCardVersion).toBeUndefined();
    expect(byId.get('DISC-AFF-FTC')?.rateCardVersion).toBeUndefined();
  });

  it('selects the highest-version active rate card when multiple versions exist for a product', () => {
    const disc: DisclosureInterpolationInput = {
      id: 'DISC-PL-RANGE',
      product: Product.PERSONAL_LOAN,
      body: 'Fixed-rate personal loans from 7.49%–24.99% APR.',
    };

    const result = interpolateDisclosuresWithRateCards(
      [disc],
      [PL_RATE_CARD_V5, PL_RATE_CARD_V4],
    );

    expect(result[0]?.body).toBe(
      'Fixed-rate personal loans from 7.99%–24.99% APR.',
    );
    expect(result[0]?.rateCardVersion).toBe(5);
  });
});
