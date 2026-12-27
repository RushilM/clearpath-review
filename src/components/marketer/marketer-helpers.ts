import {
  Channel,
  PRODUCT_LABELS,
  Product,
  type AssetStatus,
} from '@/lib/domain/enums';
import type {
  AssetDetailDTO,
  AssetSummaryDTO,
  RateCardEntryDTO,
} from '@/lib/domain/types';
import { formatApr, formatAprRange } from '@/lib/utils';

export const MARKETER_CHANNEL_LABELS: Record<Channel, string> = {
  [Channel.OWNED_WEB]: 'Web LP',
  [Channel.PAID_SEARCH]: 'Paid Search',
  [Channel.PAID_SOCIAL]: 'Social',
  [Channel.EMAIL]: 'Email',
  [Channel.SMS]: 'SMS',
  [Channel.AFFILIATE_PAGE]: 'Partner Page',
};

export function formatProductChannel(
  product: Product | 'ALL',
  channel: Channel | 'ALL',
): string {
  const productLabel =
    product === 'ALL' ? 'All Products' : PRODUCT_LABELS[product];
  const channelLabel =
    channel === 'ALL' ? 'All Channels' : MARKETER_CHANNEL_LABELS[channel];
  return `${productLabel} · ${channelLabel}`;
}

export function formatMonthDay(
  isoDate: string | Date | null | undefined,
): string {
  if (!isoDate) return '—';
  const parsed = isoDate instanceof Date ? isoDate : new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
}

export function getDaysUntilExpiry(
  isoDate: string | null | undefined,
  nowMs: number = Date.now(),
): number | null {
  if (!isoDate) return null;
  const targetMs = new Date(isoDate).getTime();
  if (Number.isNaN(targetMs)) return null;
  return Math.max(0, Math.ceil((targetMs - nowMs) / 86_400_000));
}

export function formatExpiryLabel(
  isoDate: string | null | undefined,
  nowMs: number = Date.now(),
): string {
  const days = getDaysUntilExpiry(isoDate, nowMs);
  if (days === null) return 'Expiring soon';
  if (days === 0) return 'Expires today';
  if (days === 1) return 'Expires in 1 day';
  return `Expires in ${days} days`;
}

export function isOwnedMarketingAsset(asset: AssetSummaryDTO): boolean {
  return asset.channel !== Channel.AFFILIATE_PAGE;
}

export function isMarketerRevisionStatus(status: AssetStatus): boolean {
  return (
    status === 'CHANGES_REQUESTED' ||
    status === 'STALE_RATE_DRIFT' ||
    status === 'EXPIRED'
  );
}

export function isMarketerInReviewStatus(status: AssetStatus | string): boolean {
  return (
    status === 'IN_REVIEW' ||
    status === 'ESCALATED_LEGAL' ||
    status === 'DRAFT' ||
    status === 'PENDING_REVIEW' ||
    status === 'SUBMITTED'
  );
}

export function isMarketerLiveStatus(status: AssetStatus): boolean {
  return status === 'APPROVED' || status === 'EXPIRING_SOON';
}

export function getMarketerReviewStatusLabel(asset: AssetSummaryDTO): string {
  if (asset.status === 'ESCALATED_LEGAL') {
    return 'With Legal';
  }
  if (
    asset.riskTier === 'TIER_0_FAST_TRACK' &&
    asset.openFindingsCount === 0
  ) {
    return 'Ready for fast-track';
  }
  return 'In compliance review';
}

export function formatRateCardAprSummary(rc: RateCardEntryDTO): string {
  if (
    rc.product === Product.CREDIT_CARD &&
    rc.introApr !== null &&
    rc.introMonths !== null
  ) {
    const introLabel = `${formatApr(rc.introApr, 0)} intro (${rc.introMonths} mo)`;
    const variableRange = formatAprRange(rc.minApr, rc.maxApr);
    return `${introLabel} · ${variableRange}`;
  }
  if (
    rc.product === Product.MORTGAGE_PREQUAL &&
    rc.baseRate !== null &&
    rc.minApr !== null
  ) {
    return `${formatApr(rc.minApr)} APR (${formatApr(rc.baseRate)} rate)`;
  }
  return formatAprRange(rc.minApr, rc.maxApr);
}

/**
 * Strips internal compliance-ops jargon, statutory section numbers, and
 * internal IDs so Growth Marketers see calm, plain-English feedback.
 */
export function toPlainEnglishGuidance(raw: string | null | undefined): string {
  if (!raw) return '';

  const cleaned = raw
    // Remove leading internal prefixes
    .replace(/^Non-waivable hard-stop:\s*/i, '')
    .replace(/^Returned to Marketing:\s*/i, '')
    .replace(/^Hard-stop:\s*/i, '')
    // Remove statutory parentheticals and citations
    .replace(/\s*\([^)]*(?:CFR|U\.S\.C\.|Reg\s+[A-Z]|ECOA|RESPA|TCPA|FCC|CFPB|FTC|MAP|SAFE|Townstone|Circular|FCRA)[^)]*\)/gi, '')
    .replace(/\b(?:12|15|42|47)\s+(?:CFR|U\.S\.C\.)\s*§?\s*[\d.a-z()]+/gi, '')
    .replace(/\b(?:Reg\s+[A-Z]|ECOA|RESPA|FTC\s+Act|CAN-SPAM|TCPA)\s*§\s*[\d.a-z()]+/gi, '')
    .replace(/\bCFPB\s+Circular\s+[\d-]+\b/gi, 'reward disclosure standards')
    .replace(/\bFCC\s+[\d-]+\b/gi, 'messaging rules')
    .replace(/\b(?:ECOA|Fair\s+Housing\s+Act)\b/gi, 'fair-lending guidelines')
    .replace(/\bCAN-SPAM\b/gi, 'email guidelines')
    .replace(/\bTCPA\b/gi, 'SMS')
    .replace(/\bRESPA\b/gi, 'partner disclosure')
    .replace(/\bFCRA\b/gi, 'credit offer')
    .replace(/\bUDAAP\b/gi, 'advertising')
    // Remove internal policy/rule/disclosure/rate-card codes
    .replace(/\b[A-Z]{2,5}-[A-Z0-9]{2,6}(?:-[A-Z0-9]{1,6})?\b/g, '')
    // Clean up whitespace, duplicate phrases, and dangling conjunctions/punctuation
    .replace(
      /\bfair-lending guidelines\s+and\s+fair-lending guidelines\b/gi,
      'fair-lending guidelines',
    )
    .replace(
      /\b(violating|under|per|against|of|from)\s+(?:and|or)\s+/gi,
      '$1 ',
    )
    .replace(/\b(and|or)\s+(and|or)\b/gi, '$1')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/\(\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (!cleaned) return '';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

export interface MarketerRevisionNote {
  authorName: string | null;
  body: string;
}

export function extractReviewerNoteForMarketer(
  asset: AssetSummaryDTO,
  detail: AssetDetailDTO | undefined,
): MarketerRevisionNote {
  if (asset.status === 'STALE_RATE_DRIFT') {
    return {
      authorName: null,
      body: 'Live product rates have updated since this campaign was approved. Please refresh the rate figures and resubmit.',
    };
  }

  if (asset.status === 'EXPIRED') {
    return {
      authorName: null,
      body: 'This campaign approval has expired. Please review the copy against current rates and submit a fresh version.',
    };
  }

  if (detail) {
    const reviewerComments = [...detail.comments]
      .filter((c) => !c.isResolved && c.authorRole !== 'MARKETER')
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );

    const latestComment = reviewerComments[0];
    if (latestComment) {
      return {
        authorName: latestComment.authorName,
        body: toPlainEnglishGuidance(latestComment.body),
      };
    }

    const openFinding = detail.findings.find((f) => f.status === 'OPEN');
    if (openFinding) {
      return {
        authorName: asset.assignedReviewerName,
        body: toPlainEnglishGuidance(
          openFinding.explanation || openFinding.title,
        ),
      };
    }
  }

  if (asset.topRuleTitle) {
    return {
      authorName: asset.assignedReviewerName,
      body: toPlainEnglishGuidance(asset.topRuleTitle),
    };
  }

  return {
    authorName: asset.assignedReviewerName,
    body: 'Please update this campaign copy and resubmit for review.',
  };
}
