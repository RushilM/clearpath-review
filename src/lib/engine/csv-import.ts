import Papa from 'papaparse';
import { Channel, ContentFormat, Product } from '@/lib/domain/enums';
import {
  MAX_CSV_CHARS,
  MAX_CSV_ROWS,
  type AssetMetadata,
  type ChannelFields,
} from '@/lib/domain/types';

// ============================================================================
// ClearPath Review — Legacy Excel / CSV Tracker Importer & Normalizer
// Maps messy spreadsheet aliases (PL, Google Ads, Mortgage Prequal, etc.),
// splits Paid Search "Headline | Description", and flags missing metadata.
// ============================================================================

export interface ParsedCsvIntakeItem {
  rowIndex: number;
  externalRef: string;
  title: string;
  product: Product;
  rawProduct: string;
  channel: Channel;
  rawChannel: string;
  contentFormat: ContentFormat;
  rawContent: string;
  submitter: string;
  targetLaunchDate: string | null;
  partnerName: string | null;
  notes: string | null;
  channelFields: ChannelFields;
  metadata: AssetMetadata;
  warnings: string[];
  missingFields: string[];
}

export interface ParsedCsvImportResult {
  rows: ParsedCsvIntakeItem[];
  totalRows: number;
  warningCount: number;
  errors: string[];
}

const PRODUCT_ALIAS_MAP: Record<string, Product> = {
  pl: Product.PERSONAL_LOAN,
  personal: Product.PERSONAL_LOAN,
  'personal loan': Product.PERSONAL_LOAN,
  'personal loans': Product.PERSONAL_LOAN,
  'fixed personal loan': Product.PERSONAL_LOAN,
  'unsecured loan': Product.PERSONAL_LOAN,
  personal_loan: Product.PERSONAL_LOAN,

  cc: Product.CREDIT_CARD,
  card: Product.CREDIT_CARD,
  cards: Product.CREDIT_CARD,
  'credit card': Product.CREDIT_CARD,
  'credit cards': Product.CREDIT_CARD,
  'summit card': Product.CREDIT_CARD,
  credit_card: Product.CREDIT_CARD,

  mtg: Product.MORTGAGE_PREQUAL,
  mortgage: Product.MORTGAGE_PREQUAL,
  mortgages: Product.MORTGAGE_PREQUAL,
  'mortgage prequal': Product.MORTGAGE_PREQUAL,
  'mortgage prequalification': Product.MORTGAGE_PREQUAL,
  'home loan': Product.MORTGAGE_PREQUAL,
  mortgage_prequal: Product.MORTGAGE_PREQUAL,
};

const CHANNEL_ALIAS_MAP: Record<string, Channel> = {
  'owned web': Channel.OWNED_WEB,
  web: Channel.OWNED_WEB,
  website: Channel.OWNED_WEB,
  'landing page': Channel.OWNED_WEB,
  lp: Channel.OWNED_WEB,
  owned_web: Channel.OWNED_WEB,

  'paid search': Channel.PAID_SEARCH,
  search: Channel.PAID_SEARCH,
  sem: Channel.PAID_SEARCH,
  'google ads': Channel.PAID_SEARCH,
  google: Channel.PAID_SEARCH,
  'google search': Channel.PAID_SEARCH,
  'bing ads': Channel.PAID_SEARCH,
  paid_search: Channel.PAID_SEARCH,

  'paid social': Channel.PAID_SOCIAL,
  social: Channel.PAID_SOCIAL,
  meta: Channel.PAID_SOCIAL,
  'meta ads': Channel.PAID_SOCIAL,
  facebook: Channel.PAID_SOCIAL,
  instagram: Channel.PAID_SOCIAL,
  tiktok: Channel.PAID_SOCIAL,
  linkedin: Channel.PAID_SOCIAL,
  paid_social: Channel.PAID_SOCIAL,

  email: Channel.EMAIL,
  newsletter: Channel.EMAIL,
  'email blast': Channel.EMAIL,
  'email campaign': Channel.EMAIL,

  sms: Channel.SMS,
  text: Channel.SMS,
  'text message': Channel.SMS,
  mms: Channel.SMS,

  'affiliate page': Channel.AFFILIATE_PAGE,
  affiliate: Channel.AFFILIATE_PAGE,
  partner: Channel.AFFILIATE_PAGE,
  'partner page': Channel.AFFILIATE_PAGE,
  'partner review': Channel.AFFILIATE_PAGE,
  'rate table': Channel.AFFILIATE_PAGE,
  affiliate_page: Channel.AFFILIATE_PAGE,
};

function getField(
  record: Record<string, string>,
  candidates: readonly string[],
): string {
  const entries = Object.entries(record);
  for (const candidate of candidates) {
    const target = candidate.toLowerCase().replace(/[^a-z0-9]/g, '');
    for (const [key, value] of entries) {
      const normalizedKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (normalizedKey === target && value !== undefined && value !== null) {
        return String(value).trim();
      }
    }
  }
  return '';
}

function normalizeProduct(
  raw: string,
  warnings: string[],
): Product {
  const cleaned = raw.trim();
  const key = cleaned.toLowerCase().replace(/\s+/g, ' ');
  const exact = PRODUCT_ALIAS_MAP[key];
  if (exact) {
    if (cleaned.toUpperCase() !== exact && key !== 'personal loan' && key !== 'credit card' && key !== 'mortgage prequal') {
      warnings.push(`Normalized product alias "${cleaned}" → ${exact}`);
    }
    return exact;
  }

  if (/mortgag|home|arm|fha|nmls/i.test(cleaned)) {
    warnings.push(`Inferred product "${cleaned}" → MORTGAGE_PREQUAL`);
    return Product.MORTGAGE_PREQUAL;
  }
  if (/card|summit|cash ?back/i.test(cleaned)) {
    warnings.push(`Inferred product "${cleaned}" → CREDIT_CARD`);
    return Product.CREDIT_CARD;
  }

  warnings.push(
    cleaned
      ? `Unrecognized product "${cleaned}" — defaulted to PERSONAL_LOAN`
      : 'Missing Product column — defaulted to PERSONAL_LOAN',
  );
  return Product.PERSONAL_LOAN;
}

function normalizeChannel(
  raw: string,
  warnings: string[],
): Channel {
  const cleaned = raw.trim();
  const key = cleaned.toLowerCase().replace(/\s+/g, ' ');
  const exact = CHANNEL_ALIAS_MAP[key];
  if (exact) {
    if (
      cleaned.toUpperCase() !== exact &&
      key !== 'owned web' &&
      key !== 'paid search' &&
      key !== 'paid social' &&
      key !== 'email' &&
      key !== 'sms' &&
      key !== 'affiliate page'
    ) {
      warnings.push(`Normalized channel alias "${cleaned}" → ${exact}`);
    }
    return exact;
  }

  if (/search|google|sem/i.test(cleaned)) {
    warnings.push(`Inferred channel "${cleaned}" → PAID_SEARCH`);
    return Channel.PAID_SEARCH;
  }
  if (/meta|facebook|insta|social|tiktok/i.test(cleaned)) {
    warnings.push(`Inferred channel "${cleaned}" → PAID_SOCIAL`);
    return Channel.PAID_SOCIAL;
  }
  if (/affil|partner|table|review/i.test(cleaned)) {
    warnings.push(`Inferred channel "${cleaned}" → AFFILIATE_PAGE`);
    return Channel.AFFILIATE_PAGE;
  }
  if (/sms|text/i.test(cleaned)) {
    warnings.push(`Inferred channel "${cleaned}" → SMS`);
    return Channel.SMS;
  }
  if (/email|mail/i.test(cleaned)) {
    warnings.push(`Inferred channel "${cleaned}" → EMAIL`);
    return Channel.EMAIL;
  }

  warnings.push(
    cleaned
      ? `Unrecognized channel "${cleaned}" — defaulted to OWNED_WEB`
      : 'Missing Channel column — defaulted to OWNED_WEB',
  );
  return Channel.OWNED_WEB;
}

function normalizeDateString(raw: string): string | null {
  if (!raw) return null;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toISOString().slice(0, 10);
}

/**
 * Parses a legacy ClearPath Excel/CSV compliance tracker into normalized,
 * structured intake rows ready for deterministic pre-scan and batch creation.
 */
export function parseLegacyTrackerCsv(csvText: string): ParsedCsvImportResult {
  const trimmed = csvText.trim();
  if (!trimmed) {
    return {
      rows: [],
      totalRows: 0,
      warningCount: 0,
      errors: ['CSV content is empty.'],
    };
  }

  if (trimmed.length > MAX_CSV_CHARS) {
    return {
      rows: [],
      totalRows: 0,
      warningCount: 0,
      errors: [
        `CSV content exceeds the maximum allowed size of ${MAX_CSV_CHARS.toLocaleString('en-US')} characters.`,
      ],
    };
  }

  const parsed = Papa.parse<Record<string, string>>(trimmed, {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (header) => header.trim(),
  });

  if (parsed.data.length > MAX_CSV_ROWS) {
    return {
      rows: [],
      totalRows: parsed.data.length,
      warningCount: 0,
      errors: [
        `CSV import is capped at ${MAX_CSV_ROWS} rows per batch (received ${parsed.data.length} rows). Split the tracker into smaller batches and retry.`,
      ],
    };
  }

  const errors: string[] = [];
  for (const err of parsed.errors) {
    errors.push(`Row ${(err.row ?? 0) + 1}: ${err.message}`);
  }

  const rows: ParsedCsvIntakeItem[] = [];

  for (let i = 0; i < parsed.data.length; i += 1) {
    const rawRecord = parsed.data[i];
    if (!rawRecord) continue;

    const rawCopy = getField(rawRecord, [
      'Copy_Text',
      'Copy',
      'Ad_Copy',
      'Content',
      'Body',
      'Text',
    ]);
    const rawTitle = getField(rawRecord, [
      'Asset_Title',
      'Title',
      'Campaign_Name',
      'Asset_Name',
      'Name',
    ]);

    if (!rawCopy && !rawTitle) {
      continue;
    }

    const warnings: string[] = [];
    const missingFields: string[] = [];

    const externalRef =
      getField(rawRecord, ['Campaign_ID', 'External_Ref', 'ID', 'Ref']) ||
      `CSV-${String(i + 1).padStart(3, '0')}`;
    const rawProduct = getField(rawRecord, ['Product', 'Product_Line', 'Line']);
    const rawChannel = getField(rawRecord, ['Channel', 'Placement', 'Medium']);
    const submitter =
      getField(rawRecord, ['Submitter', 'Owner', 'Submitted_By', 'Email']) ||
      'marketing-import@clearpath.com';
    const rawLaunch = getField(rawRecord, [
      'Target_Launch',
      'Target_Launch_Date',
      'Launch_Date',
      'Go_Live',
    ]);
    const partnerName =
      getField(rawRecord, [
        'Partner_Name',
        'Affiliate_Partner',
        'Partner',
        'Affiliate',
      ]) || null;
    const notes = getField(rawRecord, ['Notes', 'Comments', 'Context']) || null;

    if (!rawProduct) missingFields.push('Product');
    if (!rawChannel) missingFields.push('Channel');
    if (!rawCopy) {
      missingFields.push('Copy_Text');
      warnings.push('Missing Copy_Text — review cannot run until copy is added.');
    }

    const product = normalizeProduct(rawProduct, warnings);
    const channel = normalizeChannel(rawChannel, warnings);

    const targetLaunchDate = normalizeDateString(rawLaunch);
    if (!rawLaunch) {
      missingFields.push('Target_Launch');
      warnings.push('Missing Target_Launch date in legacy tracker row.');
    } else if (!targetLaunchDate) {
      warnings.push(`Could not parse Target_Launch "${rawLaunch}".`);
    }

    const channelFields: ChannelFields = {};
    let contentFormat: ContentFormat = ContentFormat.PLAIN_TEXT;

    if (/<\/?(?:div|span|p|html|body|section|footer|table)\b/i.test(rawCopy)) {
      contentFormat = ContentFormat.HTML;
    }

    if (channel === Channel.PAID_SEARCH) {
      contentFormat = ContentFormat.STRUCTURED_AD;
      const pipeIdx = rawCopy.indexOf('|');
      if (pipeIdx !== -1) {
        channelFields.headline = rawCopy.slice(0, pipeIdx).trim();
        channelFields.description = rawCopy.slice(pipeIdx + 1).trim();
      } else {
        const lines = rawCopy
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        channelFields.headline = lines[0] ?? rawCopy;
        channelFields.description = lines.slice(1).join(' ');
        warnings.push(
          'Paid Search copy did not include "|" separator between Headline and Description.',
        );
      }
    } else if (channel === Channel.EMAIL) {
      const subjectMatch = /^\s*Subject:\s*([^\n]+)/i.exec(rawCopy);
      if (subjectMatch) {
        channelFields.subject = subjectMatch[1].trim();
      }
    } else if (channel === Channel.PAID_SOCIAL) {
      channelFields.specialAdCategory = false;
      warnings.push(
        'Paid Social row lacks Special Ad Category attestation — defaulted to false.',
      );
    }

    const title = rawTitle || `${externalRef} — Imported ${product} Asset`;

    const metadata: AssetMetadata = {
      submissionType: 'CSV_IMPORT',
      campaignName: externalRef,
      targetLaunchDate,
      submittedBy: submitter,
      submitterEmail: submitter.includes('@') ? submitter : undefined,
      channelFields,
      notes: notes ?? undefined,
    };

    rows.push({
      rowIndex: i + 1,
      externalRef,
      title,
      product,
      rawProduct,
      channel,
      rawChannel,
      contentFormat,
      rawContent: rawCopy,
      submitter,
      targetLaunchDate,
      partnerName,
      notes,
      channelFields,
      metadata,
      warnings,
      missingFields,
    });
  }

  const warningCount = rows.reduce((sum, r) => sum + r.warnings.length, 0);

  return {
    rows,
    totalRows: rows.length,
    warningCount,
    errors,
  };
}
