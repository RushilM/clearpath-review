import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createDbConnection, ensureDbSchema } from '@/lib/db/client';
import { seedWorkspace } from '@/lib/db/seed';
import {
  buildClearPathSeed,
  CLEARPATH_LEGACY_CSV,
  SAMPLE_FORWARDED_EMAILS,
} from '@/lib/db/seed-data';
import {
  Channel,
  ContentFormat,
  DetectionType,
  PartnerCompModel,
  PartnerRiskRating,
  Product,
  RiskTier,
  RuleDomain,
  Severity,
} from '@/lib/domain/enums';
import type { AssetMetadata, RuleDTO } from '@/lib/domain/types';
import { parseLegacyTrackerCsv } from '@/lib/engine/csv-import';
import { computeDeltaDiff } from '@/lib/engine/diff';
import { parseForwardedComplianceEmail } from '@/lib/engine/email-parser';
import {
  MOCK_AFFILIATE_SLUGS,
  renderMockAffiliateHtml,
} from '@/lib/engine/mock-affiliates';
import { findMatchingPrecedents } from '@/lib/engine/precedents';
import { runDeterministicRules } from '@/lib/engine/rules';
import {
  computeLiveAnalytics,
  computePartnerHealthScore,
  computeRiskAndRouting,
} from '@/lib/engine/scoring';

const FIXED_NOW = new Date('2026-12-26T18:00:00.000Z');

describe('Deterministic Compliance Engine — 14 Seed Assets Matrix', () => {
  const seed = buildClearPathSeed(FIXED_NOW);
  const rateCardsByProduct = new Map(
    seed.rateCards.map((rc) => [rc.product as Product, rc]),
  );
  const partnersById = new Map(seed.affiliatePartners.map((p) => [p.id, p]));
  const versionsById = new Map(seed.assetVersions.map((v) => [v.id, v]));

  const expectedMatrix: Record<
    string,
    {
      ruleIds: string[];
      riskScore: number;
      riskTier: RiskTier;
    }
  > = {
    'CP-2026-001': {
      ruleIds: [],
      riskScore: 0,
      riskTier: RiskTier.TIER_0_FAST_TRACK,
    },
    'CP-2026-002': {
      ruleIds: ['REGZ-CC-01', 'REGZ-CC-02', 'UDAAP-03'],
      riskScore: 75,
      riskTier: RiskTier.TIER_2_LEGAL,
    },
    'CP-2026-003': {
      ruleIds: ['UDAAP-03'],
      riskScore: 20,
      riskTier: RiskTier.TIER_1_ANALYST,
    },
    'CP-2026-004': {
      ruleIds: ['FTC-AFF-01', 'SEC-CLOAK-01', 'UDAAP-01', 'UDAAP-03'],
      riskScore: 100,
      riskTier: RiskTier.TIER_2_LEGAL,
    },
    'CP-2026-005': {
      ruleIds: ['FTC-AFF-01', 'RATE-DRIFT-01', 'UDAAP-03'],
      riskScore: 85,
      riskTier: RiskTier.TIER_2_LEGAL,
    },
    'CP-2026-006': {
      ruleIds: ['REGN-MTG-01', 'REGN-MTG-02', 'REGZ-CL-02', 'REGZ-MTG-01'],
      riskScore: 100,
      riskTier: RiskTier.TIER_2_LEGAL,
    },
    'CP-2026-007': {
      ruleIds: ['FTC-AFF-01', 'FTC-AFF-02', 'REGN-MTG-01'],
      riskScore: 100,
      riskTier: RiskTier.TIER_2_LEGAL,
    },
    'CP-2026-008': {
      ruleIds: ['ECOA-FHA-01'],
      riskScore: 35,
      riskTier: RiskTier.TIER_2_LEGAL,
    },
    'CP-2026-009': {
      ruleIds: ['MSG-COMP-01', 'REGZ-CL-01'],
      riskScore: 40,
      riskTier: RiskTier.TIER_1_ANALYST,
    },
    'CP-2026-010': {
      ruleIds: ['MSG-COMP-01', 'UDAAP-02'],
      riskScore: 40,
      riskTier: RiskTier.TIER_1_ANALYST,
    },
    'CP-2026-011': {
      ruleIds: [],
      riskScore: 0,
      riskTier: RiskTier.TIER_0_FAST_TRACK,
    },
    'CP-2026-012': {
      ruleIds: [],
      riskScore: 0,
      riskTier: RiskTier.TIER_0_FAST_TRACK,
    },
    'CP-2026-013': {
      ruleIds: [],
      riskScore: 0,
      riskTier: RiskTier.TIER_1_ANALYST,
    },
    'CP-2026-014': {
      ruleIds: [],
      riskScore: 0,
      riskTier: RiskTier.TIER_0_FAST_TRACK,
    },
    'CP-2026-015': {
      ruleIds: [],
      riskScore: 0,
      riskTier: RiskTier.TIER_1_ANALYST,
    },
    'CP-2026-016': {
      ruleIds: [],
      riskScore: 0,
      riskTier: RiskTier.TIER_0_FAST_TRACK,
    },
  };

  it('matches exact expected rule IDs, risk scores, and routing tiers across all 16 seed assets', () => {
    expect(seed.assets).toHaveLength(16);

    for (const asset of seed.assets) {
      const expected = expectedMatrix[asset.id];
      expect(expected, `Missing expectation for ${asset.id}`).toBeDefined();

      const version = versionsById.get(asset.currentVersionId!);
      expect(version, `Missing current version for ${asset.id}`).toBeDefined();

      const metadata = JSON.parse(asset.metadataJson ?? '{}') as AssetMetadata;
      const rateCard = rateCardsByProduct.get(asset.product as Product);
      const partner = asset.affiliatePartnerId
        ? partnersById.get(asset.affiliatePartnerId)
        : null;

      const output = runDeterministicRules({
        product: asset.product as Product,
        channel: asset.channel as Channel,
        rawContent: version!.rawContent,
        format: version!.contentFormat as ContentFormat,
        metadata,
        channelFields: metadata.channelFields ?? null,
        rateCard: rateCard
          ? { workspaceId: 'test', ...rateCard, version: rateCard.version ?? 1, updatedBy: rateCard.updatedBy ?? 'System' }
          : null,
        affiliatePartner: partner
          ? {
              id: partner.id,
              name: partner.name,
              compModel: partner.compModel as PartnerCompModel,
              riskRating: partner.riskRating as PartnerRiskRating,
            }
          : null,
        now: FIXED_NOW,
      });

      const ruleIds = output.findings.map((f) => f.ruleId).sort();

      // Deduplication check: max 1 finding per ruleId
      expect(new Set(ruleIds).size, `Duplicate ruleId on ${asset.id}`).toBe(
        ruleIds.length,
      );

      // Exact rule matrix assertion
      expect(ruleIds, `Rule IDs mismatch on ${asset.id}`).toEqual(
        [...expected.ruleIds].sort(),
      );

      // Span bounds check on canonicalText
      for (const finding of output.findings) {
        if (finding.spanStart !== null && finding.spanEnd !== null) {
          expect(finding.spanStart).toBeGreaterThanOrEqual(0);
          expect(finding.spanEnd).toBeGreaterThanOrEqual(finding.spanStart);
          expect(finding.spanEnd).toBeLessThanOrEqual(output.canonicalText.length);
        }
      }

      const scoring = computeRiskAndRouting({
        findings: output.findings,
        channel: asset.channel as Channel,
        product: asset.product as Product,
        affiliateRiskRating: partner
          ? (partner.riskRating as PartnerRiskRating)
          : null,
        expiresAt: asset.expiresAt,
        autoApproveBlocked: output.securityTelemetry.cloakingBlockedTier0,
        assetId: asset.id,
        now: FIXED_NOW,
      });

      expect(scoring.riskScore, `Risk score mismatch on ${asset.id}`).toBe(
        expected.riskScore,
      );
      expect(scoring.riskTier, `Risk tier mismatch on ${asset.id}`).toBe(
        expected.riskTier,
      );

      // Seeded metadata consistency check
      expect(asset.riskScore, `Seed asset.riskScore mismatch on ${asset.id}`).toBe(
        scoring.riskScore,
      );
      expect(asset.riskTier, `Seed asset.riskTier mismatch on ${asset.id}`).toBe(
        scoring.riskTier,
      );

      // Anti-false-positive clean-pass verification on CP-2026-001 & CP-2026-014
      if (asset.id === 'CP-2026-001') {
        expect(output.findings).toHaveLength(0);
        expect(output.cleanPassBadge).toMatch(/1026\.24\(d\)\(1\)/i);
      }
      if (asset.id === 'CP-2026-014') {
        expect(output.findings).toHaveLength(0);
      }
      if (asset.id === 'CP-2026-006') {
        const mtgFinding = output.findings.find((f) => f.ruleId === 'REGZ-MTG-01');
        expect(mtgFinding?.statutoryCitation).toContain('1026.24(c), (d), (f)(3)(i)(C)');
        expect(mtgFinding?.statutoryCitation).not.toContain('(f)(2)');
      }
    }
  });

  it('produces 3-paragraph Delta Diff on CP-2026-003 (Verified in v1 + instant funding fix -> score 0)', () => {
    const v1 = seed.assetVersions.find((v) => v.id === 'VER-CP-2026-003-V1')!;
    const v2 = seed.assetVersions.find((v) => v.id === 'VER-CP-2026-003-V2')!;
    const plRateCard = rateCardsByProduct.get(Product.PERSONAL_LOAN)!;

    // Verify v1 had all 4 expected rules before revision
    const v1Out = runDeterministicRules({
      product: Product.PERSONAL_LOAN,
      channel: Channel.OWNED_WEB,
      rawContent: v1.rawContent,
      format: ContentFormat.PLAIN_TEXT,
      rateCard: { workspaceId: 'test', ...plRateCard, version: 4, updatedBy: 'Elena' },
      now: FIXED_NOW,
    });
    expect(v1Out.findings.map((f) => f.ruleId).sort()).toEqual([
      'FCRA-01',
      'REGZ-CL-01',
      'REGZ-CL-02',
      'UDAAP-01',
    ]);

    // Verify Delta Diff collapses unchanged Paragraph 1 behind "Verified in v1" badge
    const diff = computeDeltaDiff(v1.canonicalText, v2.canonicalText, {
      fromVersionNumber: 1,
      toVersionNumber: 2,
    });
    expect(diff.totalParagraphs).toBe(3);
    expect(diff.unchangedParagraphs).toBe(1);
    expect(diff.changedParagraphs).toBe(2);
    expect(diff.paragraphs[0].status).toBe('UNCHANGED');
    expect(diff.paragraphs[0].verifiedInPrevious).toBe(true);
    expect(diff.paragraphs[0].badge).toContain('Verified in v1');
    expect(diff.paragraphs[2].currentText).toContain('instant funding');
    expect(
      diff.paragraphs[2].wordChanges.some(
        (c) => c.added && c.value.toLowerCase().includes('instant funding'),
      ),
    ).toBe(true);

    // Replacing "instant funding" drops score 20 -> 0 and unlocks Tier-0
    const remediatedCopy = v2.rawContent.replace(
      'instant funding',
      'funding as soon as the next business day upon approval and verification',
    );
    const v3Out = runDeterministicRules({
      product: Product.PERSONAL_LOAN,
      channel: Channel.OWNED_WEB,
      rawContent: remediatedCopy,
      format: ContentFormat.PLAIN_TEXT,
      rateCard: { workspaceId: 'test', ...plRateCard, version: 4, updatedBy: 'Elena' },
      now: FIXED_NOW,
    });
    expect(v3Out.findings).toHaveLength(0);
    const v3Score = computeRiskAndRouting({
      findings: v3Out.findings,
      channel: Channel.OWNED_WEB,
      product: Product.PERSONAL_LOAN,
      now: FIXED_NOW,
    });
    expect(v3Score.riskScore).toBe(0);
    expect(v3Score.riskTier).toBe(RiskTier.TIER_0_FAST_TRACK);
  });

  it('supports rule disabling and custom user-added rules immediately on scan', () => {
    const v2 = seed.assetVersions.find((v) => v.id === 'VER-CP-2026-003-V2')!;
    const plRateCard = rateCardsByProduct.get(Product.PERSONAL_LOAN)!;

    const rulesWithUdaap03Disabled: RuleDTO[] = seed.rules.map((r) => ({
      id: r.id,
      name: r.name,
      domain: r.domain as RuleDomain,
      products: JSON.parse(r.productsJson ?? '["ALL"]'),
      channels: JSON.parse(r.channelsJson ?? '["ALL"]'),
      severity: r.severity as Severity,
      statutoryCitation: r.statutoryCitation,
      description: r.description,
      detectionType: r.detectionType as DetectionType,
      detectorConfig: JSON.parse(r.detectorConfigJson ?? '{}'),
      suggestedFixTemplate: r.suggestedFixTemplate ?? null,
      recommendedDisclosureId: r.recommendedDisclosureId ?? null,
      isSystem: r.isSystem ?? true,
      isActive: r.id === 'UDAAP-03' ? false : (r.isActive ?? true),
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }));

    const customRule: RuleDTO = {
      id: 'CUST-BRAND-01',
      name: 'Disallow "clearpath.com/personal-loans" without HTTPS',
      domain: RuleDomain.CUSTOM,
      products: [Product.PERSONAL_LOAN],
      channels: ['ALL'],
      severity: Severity.MEDIUM,
      statutoryCitation: 'ClearPath Internal Brand Policy § 4.2',
      description: 'Require explicit https:// prefix on vanity URLs.',
      detectionType: DetectionType.CUSTOM_PATTERN,
      detectorConfig: { pattern: 'clearpath.com/personal-loans' },
      suggestedFixTemplate: 'https://clearpath.com/personal-loans',
      recommendedDisclosureId: null,
      isSystem: false,
      isActive: true,
      createdAt: FIXED_NOW.toISOString(),
      updatedAt: FIXED_NOW.toISOString(),
    };

    const out = runDeterministicRules({
      product: Product.PERSONAL_LOAN,
      channel: Channel.OWNED_WEB,
      rawContent: v2.rawContent,
      format: ContentFormat.PLAIN_TEXT,
      rateCard: { workspaceId: 'test', ...plRateCard, version: 4, updatedBy: 'Elena' },
      activeRules: [...rulesWithUdaap03Disabled, customRule],
      now: FIXED_NOW,
    });

    expect(out.findings.map((f) => f.ruleId)).toEqual(['CUST-BRAND-01']);
  });

  it('catches edge-case Reg Z, UDAAP, ECOA phrasings and interpolates live Rate Card values into suggestedRewrite', () => {
    const plV5 = {
      workspaceId: 'test',
      ...rateCardsByProduct.get(Product.PERSONAL_LOAN)!,
      minApr: 7.99,
      repMonthlyPayment: 405.43,
      version: 5,
      updatedBy: 'Elena',
    };
    const ccRc = {
      workspaceId: 'test',
      ...rateCardsByProduct.get(Product.CREDIT_CARD)!,
      version: 3,
      updatedBy: 'Maya',
    };

    // 1. REGZ-CL-01 catches single-digit year triggers ("for 5 years") & interpolates live 7.99% / $405.43 fix
    const fiveYearOut = runDeterministicRules({
      product: Product.PERSONAL_LOAN,
      channel: Channel.OWNED_WEB,
      rawContent: 'Borrow $20,000 for 5 years with predictable fixed monthly payments.',
      rateCard: plV5,
      now: FIXED_NOW,
    });
    const regzCl01 = fiveYearOut.findings.find((f) => f.ruleId === 'REGZ-CL-01');
    expect(regzCl01).toBeDefined();
    expect(regzCl01?.suggestedRewrite).toContain('7.99%');
    expect(regzCl01?.suggestedRewrite).toContain('$405.43');
    expect(regzCl01?.suggestedRewrite).not.toContain('7.49%');

    // 2. REGZ-CL-02 catches unlabelled rate range ("Rates from 7.49%–24.99%") and integer rates ("7% interest rate")
    const rangeNoApr = runDeterministicRules({
      product: Product.PERSONAL_LOAN,
      channel: Channel.OWNED_WEB,
      rawContent: 'Personal loans with rates from 7.99%–24.99% for qualified borrowers.',
      rateCard: plV5,
      now: FIXED_NOW,
    });
    expect(rangeNoApr.findings.map((f) => f.ruleId)).toContain('REGZ-CL-02');

    const intRateNoApr = runDeterministicRules({
      product: Product.PERSONAL_LOAN,
      channel: Channel.OWNED_WEB,
      rawContent: 'Lock in a low 8% interest rate today with ClearPath.',
      rateCard: plV5,
      now: FIXED_NOW,
    });
    expect(intRateNoApr.findings.map((f) => f.ruleId)).toContain('REGZ-CL-02');

    // 3. REGZ-CC-01 catches non-zero intro APR missing proximate variable go-to APR
    const nonZeroIntro = runDeterministicRules({
      product: Product.CREDIT_CARD,
      channel: Channel.OWNED_WEB,
      rawContent: 'Get a 1.99% intro APR for 12 months on balance transfers!',
      rateCard: ccRc,
      now: FIXED_NOW,
    });
    expect(nonZeroIntro.findings.map((f) => f.ruleId)).toContain('REGZ-CC-01');

    // 4. UDAAP-01 flags "no hidden fees" even when origination fee deduction is disclosed later
    const noHiddenFees = runDeterministicRules({
      product: Product.PERSONAL_LOAN,
      channel: Channel.OWNED_WEB,
      rawContent:
        'ClearPath Personal Loans: 7.99%–24.99% APR with no hidden fees! Note: origination fees of 1%–6% are deducted from loan proceeds.',
      rateCard: plV5,
      now: FIXED_NOW,
    });
    expect(noHiddenFees.findings.map((f) => f.ruleId)).toContain('UDAAP-01');

    // 5. Broadened ECOA-FHA-01 catches off-script demographic discouragement ("Ideal for recent college grads")
    const ecoaGrad = runDeterministicRules({
      product: Product.PERSONAL_LOAN,
      channel: Channel.OWNED_WEB,
      rawContent: 'Ideal for recent college grads starting their career. 7.99%–24.99% APR.',
      rateCard: plV5,
      now: FIXED_NOW,
    });
    expect(ecoaGrad.findings.map((f) => f.ruleId)).toContain('ECOA-FHA-01');
  });
});

describe('Legacy CSV (5 rows), Forwarded Emails (2 samples), & Mock Affiliates', () => {
  const seed = buildClearPathSeed(FIXED_NOW);
  const rateCardsByProduct = new Map(
    seed.rateCards.map((rc) => [rc.product as Product, rc]),
  );

  it('normalizes and scans all 5 legacy CSV rows accurately (XLS-401..XLS-405)', () => {
    const parsed = parseLegacyTrackerCsv(CLEARPATH_LEGACY_CSV);
    expect(parsed.errors).toHaveLength(0);
    expect(parsed.rows).toHaveLength(5);

    const byRef = new Map(parsed.rows.map((r) => [r.externalRef, r]));

    // Alias normalization + missing Target_Launch check on XLS-405
    const xls405 = byRef.get('XLS-405')!;
    expect(xls405.product).toBe(Product.PERSONAL_LOAN);
    expect(xls405.channel).toBe(Channel.PAID_SEARCH);
    expect(xls405.targetLaunchDate).toBeNull();
    expect(xls405.missingFields.some((f) => /launch/i.test(f))).toBe(true);

    const scanRow = (ref: string) => {
      const row = byRef.get(ref)!;
      const rc = rateCardsByProduct.get(row.product)!;
      const out = runDeterministicRules({
        product: row.product,
        channel: row.channel,
        rawContent: row.rawContent,
        format: row.contentFormat,
        metadata: row.metadata,
        channelFields: row.channelFields,
        rateCard: { workspaceId: 'test', ...rc, version: rc.version ?? 1, updatedBy: 'System' },
        now: FIXED_NOW,
      });
      const score = computeRiskAndRouting({
        findings: out.findings,
        channel: row.channel,
        product: row.product,
        now: FIXED_NOW,
      });
      return { ruleIds: out.findings.map((f) => f.ruleId).sort(), score };
    };

    // XLS-401: Clean Tier-0 Paid Search
    const r401 = scanRow('XLS-401');
    expect(r401.ruleIds).toEqual([]);
    expect(r401.score.riskTier).toBe(RiskTier.TIER_0_FAST_TRACK);

    // XLS-402: Deferred Interest (REGZ-CC-03) + Affiliate disclosure (FTC-AFF-01)
    const r402 = scanRow('XLS-402');
    expect(r402.ruleIds).toContain('REGZ-CC-03');
    expect(r402.ruleIds).toContain('FTC-AFF-01');
    expect(r402.score.riskTier).toBe(RiskTier.TIER_2_LEGAL);

    // XLS-403: 5/1 ARM fixed misuse (REGZ-MTG-02 + REGZ-MTG-01 + REGN-MTG-02)
    const r403 = scanRow('XLS-403');
    expect(r403.ruleIds).toContain('REGZ-MTG-02');
    expect(r403.ruleIds).toContain('REGZ-MTG-01');
    expect(r403.ruleIds).toContain('REGN-MTG-02');
    expect(r403.score.riskTier).toBe(RiskTier.TIER_2_LEGAL);

    // XLS-404: FCRA prescreened email + deceptive subject (FCRA-01 + MSG-COMP-01)
    const r404 = scanRow('XLS-404');
    expect(r404.ruleIds).toContain('FCRA-01');
    expect(r404.ruleIds).toContain('MSG-COMP-01');
    expect(r404.score.riskTier).toBe(RiskTier.TIER_2_LEGAL);

    // XLS-405: Truncated Search + Payment trigger + No hidden fees + Instant funding
    const r405 = scanRow('XLS-405');
    expect(r405.ruleIds).toEqual(
      expect.arrayContaining(['CHAN-TRUNC-01', 'REGZ-CL-01', 'UDAAP-01', 'UDAAP-03']),
    );
    expect(r405.score.riskTier).toBe(RiskTier.TIER_2_LEGAL);
  });

  it('parses both sample forwarded compliance emails and catches expected violations', () => {
    expect(SAMPLE_FORWARDED_EMAILS).toHaveLength(2);

    const parsedAff = parseForwardedComplianceEmail(
      SAMPLE_FORWARDED_EMAILS[0].rawEmail,
    );
    expect(parsedAff.product).toBe(Product.PERSONAL_LOAN);
    expect(parsedAff.channel).toBe(Channel.AFFILIATE_PAGE);
    expect(parsedAff.affiliatePartnerName).toBe('RatePulse Financial');
    const affOut = runDeterministicRules({
      product: parsedAff.product,
      channel: parsedAff.channel,
      rawContent: parsedAff.rawContent,
      metadata: parsedAff.metadata,
      channelFields: parsedAff.channelFields,
      rateCard: {
        workspaceId: 'test',
        ...rateCardsByProduct.get(Product.PERSONAL_LOAN)!,
        version: 4,
        updatedBy: 'Elena',
      },
      now: FIXED_NOW,
    });
    expect(affOut.findings.map((f) => f.ruleId)).toEqual(
      expect.arrayContaining(['RATE-DRIFT-01', 'UDAAP-01', 'UDAAP-03', 'FTC-AFF-01']),
    );

    const parsedCard = parseForwardedComplianceEmail(
      SAMPLE_FORWARDED_EMAILS[1].rawEmail,
    );
    expect(parsedCard.product).toBe(Product.CREDIT_CARD);
    expect(parsedCard.channel).toBe(Channel.EMAIL);
    const cardOut = runDeterministicRules({
      product: parsedCard.product,
      channel: parsedCard.channel,
      rawContent: parsedCard.rawContent,
      metadata: parsedCard.metadata,
      channelFields: parsedCard.channelFields,
      rateCard: {
        workspaceId: 'test',
        ...rateCardsByProduct.get(Product.CREDIT_CARD)!,
        version: 3,
        updatedBy: 'Maya',
      },
      now: FIXED_NOW,
    });
    expect(cardOut.findings.map((f) => f.ruleId)).toEqual(
      expect.arrayContaining(['REGZ-CC-01', 'REGZ-CC-02', 'UDAAP-02', 'MSG-COMP-01']),
    );
  });

  it('verifies all 4 self-hosted mock affiliate HTML pages & partner health score formula', () => {
    expect(MOCK_AFFILIATE_SLUGS).toEqual([
      'ratepulse-loans',
      'fastloans-review',
      'homescore-mortgage',
      'creditwisely-loans',
    ]);

    const plRc = {
      workspaceId: 'test',
      ...rateCardsByProduct.get(Product.PERSONAL_LOAN)!,
      version: 4,
      updatedBy: 'Elena',
    };

    const fastLoansOut = runDeterministicRules({
      product: Product.PERSONAL_LOAN,
      channel: Channel.AFFILIATE_PAGE,
      rawContent: renderMockAffiliateHtml('fastloans-review'),
      format: ContentFormat.HTML,
      rateCard: plRc,
      now: FIXED_NOW,
    });
    expect(fastLoansOut.findings.map((f) => f.ruleId)).toEqual(
      expect.arrayContaining(['SEC-CLOAK-01', 'UDAAP-01', 'UDAAP-03', 'FTC-AFF-01']),
    );

    const creditWiselyClean = runDeterministicRules({
      product: Product.PERSONAL_LOAN,
      channel: Channel.AFFILIATE_PAGE,
      rawContent: renderMockAffiliateHtml('creditwisely-loans'),
      format: ContentFormat.HTML,
      rateCard: plRc,
      now: FIXED_NOW,
    });
    expect(creditWiselyClean.findings).toHaveLength(0);

    // Partner Health Score calibration (44, 0, 37, 100)
    expect(
      computePartnerHealthScore({
        openDriftCount: 1,
        crit30d: 1,
        high30d: 2,
        hasCloaking: false,
      }).complianceScore,
    ).toBe(44);
    expect(
      computePartnerHealthScore({
        openDriftCount: 1,
        crit30d: 2,
        high30d: 2,
        hasCloaking: true,
      }).complianceScore,
    ).toBe(0);
    expect(
      computePartnerHealthScore({
        openDriftCount: 1,
        crit30d: 2,
        high30d: 1,
        hasCloaking: false,
      }).complianceScore,
    ).toBe(37);
    expect(
      computePartnerHealthScore({
        openDriftCount: 0,
        crit30d: 0,
        high30d: 0,
        hasCloaking: false,
      }).complianceScore,
    ).toBe(100);
  });
});

describe('Compliance Precedent Memory & Live Boot Analytics', () => {
  it('matches CP-2026-012 as #1 precedent for CP-2026-003 and computes exact boot KPIs', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'clearpath-matrix-'));
    const dbUrl = `file:${path.join(tmpDir, 'test.db')}`;
    const { client, db } = createDbConnection({ url: dbUrl });

    try {
      await ensureDbSchema(client, dbUrl);
      await seedWorkspace(db, 'ws_matrix', { now: FIXED_NOW });

      const precedents = await findMatchingPrecedents(
        db,
        'ws_matrix',
        'CP-2026-003',
      );
      expect(precedents.length).toBeGreaterThanOrEqual(1);
      expect(precedents[0].assetId).toBe('CP-2026-012');
      expect(precedents[0].product).toBe(Product.PERSONAL_LOAN);
      expect(precedents[0].similarityScore).toBeGreaterThan(0);

      const analytics = await computeLiveAnalytics(db, 'ws_matrix', FIXED_NOW);
      expect(analytics.legacyBaseline.medianTatHours).toBe(72);
      expect(analytics.kpis.medianTatHours).toBe(3.5);
      expect(analytics.kpis.slaAttainmentPct).toBe(93.8);
      expect(analytics.kpis.firstPassApprovalPct).toBe(66.7);
      expect(analytics.kpis.avgRevisionRounds).toBe(0.33);
      expect(analytics.kpis.tier0FastTrackPct).toBe(31.3);
      expect(analytics.kpis.openDriftAlertsCount).toBe(3);
      expect(analytics.kpis.expiringSoonCount).toBe(1);
    } finally {
      client.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
