import { Channel, ContentFormat, Product } from '@/lib/domain/enums';
import type { AssetMetadata, ChannelFields } from '@/lib/domain/types';

// ============================================================================
// ClearPath Review — Forwarded Compliance Email Intake Parser
// Bridges ClearPath's legacy compliance@clearpath.com inbox into structured,
// pre-triaged review tickets in one click.
// ============================================================================

export interface ParsedForwardedEmail {
  title: string;
  product: Product;
  channel: Channel;
  contentFormat: ContentFormat;
  rawContent: string;
  submitterName: string;
  submitterEmail: string | null;
  affiliatePartnerName: string | null;
  affiliatePartnerSlugHint: string | null;
  targetLaunchDate: string | null;
  emailSubject: string | null;
  emailFrom: string | null;
  emailDate: string | null;
  channelFields: ChannelFields;
  metadata: AssetMetadata;
  confidenceSignals: string[];
  warnings: string[];
}

const KNOWN_PARTNERS: ReadonlyArray<{
  name: string;
  slug: string;
  regex: RegExp;
}> = [
  {
    name: 'RatePulse Financial',
    slug: 'ratepulse-loans',
    regex: /\brate\s*pulse\b/i,
  },
  {
    name: 'FastLoansReview.io',
    slug: 'fastloans-review',
    regex: /\bfast\s*loans?\s*review\b/i,
  },
  {
    name: 'HomeScore Compare',
    slug: 'homescore-mortgage',
    regex: /\bhome\s*score\b/i,
  },
  {
    name: 'CreditWisely Editorial',
    slug: 'creditwisely-loans',
    regex: /\bcredit\s*wisely\b/i,
  },
];

function extractHeaderValue(text: string, headerName: string): string | null {
  const regex = new RegExp(`^${headerName}:\\s*(.+)$`, 'gim');
  let lastMatch: string | null = null;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const val = match[1].trim();
    if (val.length > 0) {
      lastMatch = val;
    }
  }
  return lastMatch;
}

function parseFromHeader(fromHeader: string | null): {
  name: string;
  email: string | null;
} {
  if (!fromHeader) {
    return { name: 'Forwarded Email Intake', email: null };
  }
  const angleMatch = /^"?([^"<]+?)"?\s*<([^>]+)>$/.exec(fromHeader.trim());
  if (angleMatch) {
    return {
      name: angleMatch[1].trim(),
      email: angleMatch[2].trim().toLowerCase(),
    };
  }
  const emailOnly = /([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i.exec(fromHeader);
  if (emailOnly) {
    const local = emailOnly[1].split('@')[0].replace(/[._-]+/g, ' ');
    const titleCased = local.replace(/\b\w/g, (c) => c.toUpperCase());
    return {
      name: titleCased,
      email: emailOnly[1].toLowerCase(),
    };
  }
  return { name: fromHeader.trim(), email: null };
}

function parseTargetLaunchDate(text: string): string | null {
  const labelPatterns = [
    /(?:target\s+launch|launch\s+date|go[- ]?live|scheduled\s+for|publish(?:ing)?\s+(?:on|date))[:\s-]+([^\n]+)/i,
  ];

  for (const regex of labelPatterns) {
    const match = regex.exec(text);
    if (match?.[1]) {
      const rawVal = match[1].trim();
      const parsed = new Date(rawVal);
      if (!Number.isNaN(parsed.getTime())) {
        return parsed.toISOString().slice(0, 10);
      }
      // Handle relative weekday labels like "Next Friday" or "Thursday 10:00 AM ET"
      const dayNames = [
        'sunday',
        'monday',
        'tuesday',
        'wednesday',
        'thursday',
        'friday',
        'saturday',
      ];
      const lower = rawVal.toLowerCase();
      for (let i = 0; i < dayNames.length; i += 1) {
        if (lower.includes(dayNames[i])) {
          const now = new Date();
          const currentDay = now.getUTCDay();
          let delta = (i - currentDay + 7) % 7;
          if (delta === 0 || lower.includes('next ')) {
            delta += 7;
          }
          const resolved = new Date(now.getTime() + delta * 86_400_000);
          return resolved.toISOString().slice(0, 10);
        }
      }
      return rawVal;
    }
  }
  return null;
}

function parseSmsSendHour(text: string): {
  sendTimeLocal?: string;
  sendHourLocal?: number;
} {
  const match =
    /(?:send\s*time|scheduled\s*(?:send|at)|sending\s+at)[:\s-]+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i.exec(
      text,
    );
  if (!match) return {};
  let hour = parseInt(match[1], 10);
  const minute = match[2] ?? '00';
  const meridiem = match[3]?.toLowerCase();
  if (meridiem === 'pm' && hour < 12) hour += 12;
  if (meridiem === 'am' && hour === 12) hour = 0;
  if (!Number.isFinite(hour) || hour < 0 || hour > 23) return {};
  return {
    sendTimeLocal: `${String(hour).padStart(2, '0')}:${minute}`,
    sendHourLocal: hour,
  };
}

function inferProduct(
  combined: string,
  signals: string[],
): Product {
  if (
    /\b(?:mortgage|prequal|pre-?qual|30[- ]?year\s+fixed|5\/1\s+arm|home\s*buyer|escrow|nmls|homescore)\b/i.test(
      combined,
    )
  ) {
    signals.push('Product inferred: MORTGAGE_PREQUAL');
    return Product.MORTGAGE_PREQUAL;
  }
  if (
    /\b(?:credit\s+card|summit\s+card|cash\s*back|schumer|annual\s+fee|intro\s+apr|balance\s+transfer)\b/i.test(
      combined,
    )
  ) {
    signals.push('Product inferred: CREDIT_CARD');
    return Product.CREDIT_CARD;
  }
  signals.push('Product inferred: PERSONAL_LOAN');
  return Product.PERSONAL_LOAN;
}

function inferChannel(
  combined: string,
  hasPartner: boolean,
  signals: string[],
): Channel {
  if (
    hasPartner ||
    /\b(?:affiliate|partner\s+(?:page|review|table|placement|widget)|comparison\s+table)\b/i.test(
      combined,
    )
  ) {
    signals.push('Channel inferred: AFFILIATE_PAGE');
    return Channel.AFFILIATE_PAGE;
  }
  if (/\b(?:google\s+ads?|paid\s+search|sem\b|search\s+ad|headline\s*\|)\b/i.test(combined)) {
    signals.push('Channel inferred: PAID_SEARCH');
    return Channel.PAID_SEARCH;
  }
  if (/\b(?:meta\s+ad|facebook|instagram|tiktok|paid\s+social|social\s+ad)\b/i.test(combined)) {
    signals.push('Channel inferred: PAID_SOCIAL');
    return Channel.PAID_SOCIAL;
  }
  if (/\b(?:sms|text\s+message|text\s+blast|mms|160\s*char)\b/i.test(combined)) {
    signals.push('Channel inferred: SMS');
    return Channel.SMS;
  }
  if (/\b(?:email\s+(?:blast|campaign|promo|draft|copy)|newsletter|subject\s+line)\b/i.test(combined)) {
    signals.push('Channel inferred: EMAIL');
    return Channel.EMAIL;
  }
  signals.push('Channel inferred: OWNED_WEB');
  return Channel.OWNED_WEB;
}

function extractCleanCopyFromBody(rawEmail: string): string {
  const normalized = rawEmail.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  // If the email explicitly marks a copy block (e.g., "--- Copy ---", "Proposed Copy:", "Ad Copy:", "Copy:")
  const explicitBlock =
    /(?:-{2,}\s*(?:proposed\s+|ad\s+|draft\s+)?copy\s*-{2,}|(?:proposed\s+copy|ad\s+copy|draft\s+copy|placement\s+copy|copy\s+for\s+review|copy)\s*:)\s*\n+([\s\S]+)$/i.exec(
      normalized,
    );

  let body = explicitBlock ? explicitBlock[1] : normalized;

  // If there is a forwarded message separator and no explicit copy marker, focus on the forwarded payload
  if (!explicitBlock) {
    const fwdMatch =
      /(?:^|\n)\s*(?:-{3,}\s*forwarded\s+message\s*-{3,}|begin\s+forwarded\s+message:?)\s*\n([\s\S]+)$/i.exec(
        body,
      );
    if (fwdMatch) {
      body = fwdMatch[1];
    }

    const lines = body.split('\n');
    const keptLines: string[] = [];
    let passedHeaderBlock = false;

    for (const line of lines) {
      const trimmed = line.trim();

      if (
        !passedHeaderBlock &&
        /^(?:from|to|cc|bcc|date|sent|subject|reply-to|partner|product|channel|target\s+launch|launch\s+date|url|send\s+time|email\s+subject)\s*:/i.test(
          trimmed,
        )
      ) {
        continue;
      }

      if (!passedHeaderBlock && trimmed === '') {
        passedHeaderBlock = true;
        continue;
      }

      passedHeaderBlock = true;

      // Skip typical email greetings / forwarding chatter / closing asks
      if (
        /^(?:hi|hey|hello)\s+[a-z0-9 ,.-]{1,30}(?:,|—|-|$)/i.test(trimmed) ||
        /^(?:fyi|fyi,|forwarding\s+this|can\s+(?:you|we)\s+(?:please\s+)?review|please\s+review|attached\s+below|see\s+below|let\s+us\s+know\s+if\s+we\s+are\s+good)/i.test(
          trimmed,
        )
      ) {
        continue;
      }

      keptLines.push(line.replace(/^>\s?/, ''));
    }

    body = keptLines.join('\n');
  }

  // Strip trailing sign-off / email signature block
  const sigMatch =
    /\n\s*(?:thanks,?|thank\s+you,?|best,?|best\s+regards,?|cheers,?|let\s+us\s+know\b|sent\s+from\s+my\s+iphone|--\s*$)/i.exec(
      body,
    );
  if (sigMatch && sigMatch.index > 25) {
    body = body.slice(0, sigMatch.index);
  }

  // Strip stray metadata lines inside the extracted copy block
  const cleanedLines = body
    .split('\n')
    .filter(
      (line) =>
        !/^\s*(?:partner|product|channel|target\s+launch|launch\s+date|monitored\s+url|send\s+time|email\s+subject)\s*:/i.test(
          line,
        ),
    );

  const result = cleanedLines.join('\n').trim();
  return result.length > 0 ? result : normalized.trim();
}

/**
 * Parses a raw forwarded compliance@clearpath.com email thread into a structured
 * intake payload ready for live deterministic pre-flight analysis.
 */
export function parseForwardedComplianceEmail(
  rawEmail: string,
): ParsedForwardedEmail {
  const trimmed = rawEmail.trim();
  const confidenceSignals: string[] = [];
  const warnings: string[] = [];

  const emailFrom = extractHeaderValue(trimmed, 'From');
  const emailSubject = extractHeaderValue(trimmed, 'Subject');
  const emailDate = extractHeaderValue(trimmed, 'Date') ?? extractHeaderValue(trimmed, 'Sent');
  const { name: submitterName, email: submitterEmail } = parseFromHeader(emailFrom);

  // Detect affiliate partner from known registry or explicit "Partner:" line
  let affiliatePartnerName: string | null = null;
  let affiliatePartnerSlugHint: string | null = null;

  for (const partner of KNOWN_PARTNERS) {
    if (partner.regex.test(trimmed)) {
      affiliatePartnerName = partner.name;
      affiliatePartnerSlugHint = partner.slug;
      confidenceSignals.push(`Matched partner: ${partner.name}`);
      break;
    }
  }

  if (!affiliatePartnerName) {
    const explicitPartner = extractHeaderValue(trimmed, 'Partner');
    if (explicitPartner) {
      affiliatePartnerName = explicitPartner;
      confidenceSignals.push(`Extracted partner header: ${explicitPartner}`);
    }
  }

  const product = inferProduct(trimmed, confidenceSignals);
  const channel = inferChannel(
    trimmed,
    affiliatePartnerName !== null,
    confidenceSignals,
  );

  const targetLaunchDate = parseTargetLaunchDate(trimmed);
  if (targetLaunchDate) {
    confidenceSignals.push(`Extracted target launch: ${targetLaunchDate}`);
  } else {
    warnings.push('No target launch date detected in email thread.');
  }

  const rawContent = extractCleanCopyFromBody(trimmed);
  let contentFormat: ContentFormat = ContentFormat.PLAIN_TEXT;
  if (/<\/?(?:div|span|p|html|body|section|footer|table)\b/i.test(rawContent)) {
    contentFormat = ContentFormat.HTML;
  }

  const channelFields: ChannelFields = {};

  const urlMatch = /(https?:\/\/[^\s<>"]+|\/mock-affiliates\/[a-z0-9-]+)/i.exec(
    trimmed,
  );
  if (urlMatch) {
    channelFields.monitoredUrl = urlMatch[1];
  }

  if (channel === Channel.PAID_SEARCH) {
    contentFormat = ContentFormat.STRUCTURED_AD;
    const pipeIdx = rawContent.indexOf('|');
    if (pipeIdx !== -1) {
      channelFields.headline = rawContent.slice(0, pipeIdx).trim();
      channelFields.description = rawContent.slice(pipeIdx + 1).trim();
    }
  }

  if (channel === Channel.EMAIL) {
    const explicitEmailSubject = extractHeaderValue(trimmed, 'Email Subject');
    const copySubjectMatch = /^\s*Subject\s*(?:Line)?:\s*([^\n]+)/im.exec(rawContent);
    if (explicitEmailSubject) {
      channelFields.subject = explicitEmailSubject;
      confidenceSignals.push(`Extracted campaign subject: ${explicitEmailSubject}`);
    } else if (copySubjectMatch) {
      channelFields.subject = copySubjectMatch[1].trim();
    } else if (emailSubject) {
      channelFields.subject = emailSubject.replace(/^(?:(?:Fwd|Fw|Re):\s*)+/i, '').trim();
    }
  }

  if (channel === Channel.SMS) {
    const smsTime = parseSmsSendHour(trimmed);
    if (smsTime.sendHourLocal !== undefined) {
      channelFields.sendHourLocal = smsTime.sendHourLocal;
      channelFields.sendTimeLocal = smsTime.sendTimeLocal;
      confidenceSignals.push(`Extracted SMS send time: ${smsTime.sendTimeLocal}`);
    }
  }

  if (channel === Channel.PAID_SOCIAL) {
    channelFields.specialAdCategory =
      /special\s+ad\s+category\s*(?::|=|\s+is)?\s*(?:true|yes|enabled|on)/i.test(
        trimmed,
      );
  }

  const cleanSubjectTitle = emailSubject
    ? emailSubject.replace(/^(?:(?:Fwd|Fw|Re):\s*)+/i, '').trim()
    : null;
  const title =
    cleanSubjectTitle && cleanSubjectTitle.length > 0
      ? cleanSubjectTitle
      : `${affiliatePartnerName ?? 'Email Intake'} — ${product.replace(/_/g, ' ')} Review`;

  const metadata: AssetMetadata = {
    submissionType: 'EMAIL_FORWARD',
    targetLaunchDate,
    submittedBy: submitterName,
    submitterEmail: submitterEmail ?? undefined,
    sourceUrl: channelFields.monitoredUrl ?? null,
    channelFields,
    emailRawSubject: emailSubject ?? undefined,
    emailSender: emailFrom ?? undefined,
  };

  return {
    title,
    product,
    channel,
    contentFormat,
    rawContent,
    submitterName,
    submitterEmail,
    affiliatePartnerName,
    affiliatePartnerSlugHint,
    targetLaunchDate,
    emailSubject,
    emailFrom,
    emailDate,
    channelFields,
    metadata,
    confidenceSignals,
    warnings,
  };
}
