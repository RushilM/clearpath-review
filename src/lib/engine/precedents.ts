import { and, eq, inArray, ne } from 'drizzle-orm';
import {
  AssetStatus,
  CHANNEL_LABELS,
  Channel,
  PRODUCT_LABELS,
  Product,
} from '@/lib/domain/enums';
import type { PrecedentMatchDTO } from '@/lib/domain/types';
import type { DbOrTx } from '@/lib/db/client';
import { assetVersions, assets, findings } from '@/lib/db/schema';
import { extractClaimsFromText } from './rate-card';

// ============================================================================
// ClearPath Review — Compliance Precedent Memory Matcher
// Surfaces previously approved ClearPath assets matching product, rule family,
// and claim/token similarity so reviewers can reuse verified wording in 1 click.
// ============================================================================

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'your',
  'from',
  'that',
  'this',
  'will',
  'are',
  'not',
  'has',
  'have',
  'our',
  'all',
  'you',
  'can',
  'get',
  'see',
  'per',
  'into',
  'when',
  'then',
  'only',
  'more',
  'based',
  'apply',
  'today',
  'clearpath',
  'financial',
]);

function tokenize(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9%$]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !STOP_WORDS.has(t));
  return new Set(tokens);
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union > 0 ? intersection / union : 0;
}

interface TopicFeature {
  label: string;
  rulePrefixes: readonly string[];
  regex: RegExp;
}

const COMPLIANCE_TOPIC_FEATURES: readonly TopicFeature[] = [
  {
    label: 'Verified APR & Origination Fee Disclosure',
    rulePrefixes: ['UDAAP-01', 'REGZ-CL-01', 'REGZ-CL-02', 'RATE-DRIFT-01'],
    regex: /\borigination\s+fees?\b|\b7\.49%|\bmonthly\s+payments?\b/i,
  },
  {
    label: 'Soft / Hard Credit Inquiry Wording',
    rulePrefixes: ['FCRA-01', 'UDAAP-03'],
    regex: /\bsoft\s+credit\s+(?:pull|inquiry)\b|\bhard\s+credit\s+(?:pull|inquiry)\b/i,
  },
  {
    label: 'Intro APR & Variable Go-To Disclosure',
    rulePrefixes: ['REGZ-CC-01', 'REGZ-CC-02', 'REGZ-CC-03'],
    regex: /\bintro\s+APR\b|\bvariable\s+APR\b|\bSchumer\s+Box\b/i,
  },
  {
    label: 'Card Rewards Cap & Spend Threshold',
    rulePrefixes: ['UDAAP-02'],
    regex: /\bcash\s*back\b|\$1,500\/qtr|\$4,000\b/i,
  },
  {
    label: 'Mortgage Escrow & NMLS Disclosure',
    rulePrefixes: ['REGZ-MTG-01', 'REGZ-MTG-02', 'REGN-MTG-01', 'REGN-MTG-02'],
    regex: /\btaxes\s+and\s+insurance\b|\bNMLS\s*#?\s*194820\b|\bnot\s+a\s+commitment\s+to\s+lend\b/i,
  },
  {
    label: 'FTC Affiliate Material Connection',
    rulePrefixes: ['FTC-AFF-01', 'FTC-AFF-02'],
    regex: /\badvertiser\s+disclosure\b|\breceive\s+compensation\b/i,
  },
];

function extractBestReusableExcerpt(
  approvedCopy: string,
  openRuleIds: Set<string>,
): string {
  const sentences = approvedCopy
    .replace(/\r\n/g, '\n')
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 15);

  if (sentences.length === 0) {
    return approvedCopy.slice(0, 260);
  }

  // Prefer sentences directly addressing any open finding rule family on current asset
  if (openRuleIds.size > 0) {
    const scored = sentences.map((sentence) => {
      let relevance = 0;
      for (const feat of COMPLIANCE_TOPIC_FEATURES) {
        const matchesOpenRule = feat.rulePrefixes.some((id) =>
          openRuleIds.has(id),
        );
        if (matchesOpenRule && feat.regex.test(sentence)) {
          relevance += 2;
        }
      }
      return { sentence, relevance };
    });

    const top = scored
      .filter((s) => s.relevance > 0)
      .sort((a, b) => b.relevance - a.relevance)
      .slice(0, 2)
      .map((s) => s.sentence);

    if (top.length > 0) {
      return top.join(' ').slice(0, 320);
    }
  }

  return sentences.slice(0, 2).join(' ').slice(0, 320);
}

/**
 * Matches previously APPROVED / EXPIRING_SOON assets in the same workspace
 * against the target asset by product, rule family, and claim/token similarity.
 * Returns top 1–3 PrecedentMatchDTOs with verified reusable excerpts.
 */
export async function findMatchingPrecedents(
  db: DbOrTx,
  workspaceId: string,
  currentAssetId: string,
  options?: { limit?: number },
): Promise<PrecedentMatchDTO[]> {
  const limit = Math.max(1, Math.min(5, options?.limit ?? 3));

  const [currentAsset] = await db
    .select()
    .from(assets)
    .where(
      and(
        eq(assets.workspaceId, workspaceId),
        eq(assets.id, currentAssetId),
      ),
    )
    .limit(1);

  if (!currentAsset) {
    return [];
  }

  const [candidateAssets, currentFindings, currentVersionRows] =
    await Promise.all([
      db
        .select()
        .from(assets)
        .where(
          and(
            eq(assets.workspaceId, workspaceId),
            ne(assets.id, currentAssetId),
            inArray(assets.status, [
              AssetStatus.APPROVED,
              AssetStatus.EXPIRING_SOON,
            ]),
          ),
        ),
      currentAsset.currentVersionId
        ? db
            .select()
            .from(findings)
            .where(
              and(
                eq(findings.workspaceId, workspaceId),
                eq(findings.assetVersionId, currentAsset.currentVersionId),
              ),
            )
        : Promise.resolve([]),
      currentAsset.currentVersionId
        ? db
            .select()
            .from(assetVersions)
            .where(
              and(
                eq(assetVersions.workspaceId, workspaceId),
                eq(assetVersions.id, currentAsset.currentVersionId),
              ),
            )
            .limit(1)
        : Promise.resolve([]),
    ]);

  if (candidateAssets.length === 0) {
    return [];
  }

  const candidateVersionIds = candidateAssets
    .map((a) => a.approvedVersionId ?? a.currentVersionId)
    .filter((id): id is string => Boolean(id));

  const candidateVersionRows =
    candidateVersionIds.length > 0
      ? await db
          .select()
          .from(assetVersions)
          .where(
            and(
              eq(assetVersions.workspaceId, workspaceId),
              inArray(assetVersions.id, candidateVersionIds),
            ),
          )
      : [];

  const versionsById = new Map(candidateVersionRows.map((v) => [v.id, v]));
  const currentText = currentVersionRows[0]?.canonicalText ?? currentAsset.title;
  const currentTokens = tokenize(`${currentAsset.title} ${currentText}`);
  const currentClaims = extractClaimsFromText(currentText);
  const openRuleIds = new Set(currentFindings.map((f) => f.ruleId));

  const scored: PrecedentMatchDTO[] = [];

  for (const candidate of candidateAssets) {
    const versionId = candidate.approvedVersionId ?? candidate.currentVersionId;
    if (!versionId) continue;
    const version = versionsById.get(versionId);
    if (!version) continue;

    const candidateText = version.canonicalText;
    const candidateTokens = tokenize(`${candidate.title} ${candidateText}`);
    const candidateClaims = extractClaimsFromText(candidateText);

    let score = 0;
    const matchedTopics: string[] = [];

    // 1. Product alignment (0.40)
    if (candidate.product === currentAsset.product) {
      score += 0.4;
      matchedTopics.push(PRODUCT_LABELS[candidate.product as Product]);
    }

    // 2. Channel alignment (0.15)
    if (candidate.channel === currentAsset.channel) {
      score += 0.15;
      matchedTopics.push(CHANNEL_LABELS[candidate.channel as Channel]);
    }

    // 3. Compliance topic & open-rule remediation overlap (up to 0.25)
    let topicHits = 0;
    for (const feat of COMPLIANCE_TOPIC_FEATURES) {
      const candidateHas = feat.regex.test(candidateText);
      const currentNeeds =
        feat.regex.test(currentText) ||
        feat.rulePrefixes.some((r) => openRuleIds.has(r));
      if (candidateHas && currentNeeds) {
        topicHits += 1;
        matchedTopics.push(feat.label);
      }
    }
    score += Math.min(0.25, topicHits * 0.125);

    // 4. Financial claim structure overlap (up to 0.10)
    let claimOverlap = 0;
    if (currentClaims.hasAprLabel && candidateClaims.hasAprLabel) {
      claimOverlap += 0.04;
    }
    if (
      currentClaims.monthlyPayments.length > 0 &&
      candidateClaims.monthlyPayments.length > 0
    ) {
      claimOverlap += 0.03;
    }
    if (
      currentClaims.originationFeeRange &&
      candidateClaims.originationFeeRange
    ) {
      claimOverlap += 0.03;
    }
    score += Math.min(0.1, claimOverlap);

    // 5. Token Jaccard similarity (up to 0.20)
    const tokenSim = jaccardSimilarity(currentTokens, candidateTokens);
    score += Math.min(0.2, tokenSim * 0.6);

    const clampedScore = Number(Math.min(0.99, score).toFixed(2));
    if (clampedScore < 0.25) continue;

    scored.push({
      assetId: candidate.id,
      assetCode: candidate.assetCode,
      title: candidate.title,
      product: candidate.product as Product,
      channel: candidate.channel as Channel,
      approvedAt: candidate.approvedAt ?? candidate.updatedAt,
      approvedBy: candidate.approvedBy ?? null,
      approvedExcerpt: extractBestReusableExcerpt(candidateText, openRuleIds),
      fullApprovedCopy: candidateText,
      matchedRulesOrTopics: Array.from(new Set(matchedTopics)).slice(0, 4),
      similarityScore: clampedScore,
    });
  }

  return scored
    .sort(
      (a, b) =>
        b.similarityScore - a.similarityScore ||
        b.approvedAt.localeCompare(a.approvedAt),
    )
    .slice(0, limit);
}
