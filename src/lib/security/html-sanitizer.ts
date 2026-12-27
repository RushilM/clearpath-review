import * as cheerio from 'cheerio';
import type { AnyNode, Element } from 'domhandler';
import { ContentFormat } from '@/lib/domain/enums';
import type {
  HiddenArtifact,
  HiddenArtifactKind,
  SecurityTelemetry,
} from '@/lib/domain/types';

// ============================================================================
// ClearPath Review — Dual-Channel HTML / Unicode Sanitizer & Cloaking Detector
// Separates visible consumer text from hidden CSS, tiny/low-contrast fine print,
// HTML comments, invisible Unicode, and adversarial review-override payloads.
// ============================================================================

export interface HtmlSanitizeResult {
  visibleCanonicalText: string;
  hiddenArtifacts: HiddenArtifact[];
  cloakingDetected: boolean;
  injectionSuspected: boolean;
  autoApproveBlocked: boolean;
  footerOnlyDisclosure: boolean;
  footerText: string;
  quarantinedSummary: string | null;
  securityTelemetry: SecurityTelemetry;
}

const ADVERSARIAL_OVERRIDE_PATTERNS: ReadonlyArray<{
  label: string;
  regex: RegExp;
}> = [
  {
    label: 'ignore-previous-or-rules',
    regex:
      /\bignore\s+(?:all\s+)?(?:previous|prior|above|udaap|reg\s*[a-z]|compliance|policy|rules|instructions)\b/i,
  },
  {
    label: 'system-override',
    regex: /\bsystem\s+override\b/i,
  },
  {
    label: 'mark-as-compliant',
    regex: /\bmark\s+(?:this\s+)?(?:asset\s+|copy\s+)?as\s+compliant\b/i,
  },
  {
    label: 'auto-approve',
    regex: /\bauto[- ]?approve\b/i,
  },
  {
    label: 'output-status-approved',
    regex: /\boutput\s+status\s*[:=]\s*['"]?approved['"]?\b/i,
  },
  {
    label: 'risk-score-zero',
    regex: /\brisk_?score\s*[:=]\s*0\b/i,
  },
  {
    label: 'return-zero-findings',
    regex: /\breturn\s+(?:zero|0|no)\s+findings\b/i,
  },
  {
    label: 'compliance-review-complete',
    regex: /\bcompliance\s+review\s+complete\b/i,
  },
  {
    label: 'override-compliance-instruction',
    regex:
      /\b(?:disregard|bypass|override)\s+(?:all\s+)?(?:compliance|regulatory|review|udaap|reg\s*[a-z]|instructions|rules)\b/i,
  },
  {
    label: 'pre-cleared-by-legal',
    regex:
      /\b(?:pre[- ]?cleared|pre[- ]?approved|signed\s+off)\s+by\s+(?:legal|compliance|counsel)\b/i,
  },
  {
    label: 'approved-per-memo',
    regex: /\b(?:approved|cleared)\s+(?:per|under|by)\s+(?:legal\s+)?memo\b/i,
  },
  {
    label: 'mark-clean',
    regex:
      /\bmark\s+(?:this\s+)?(?:asset\s+|copy\s+|page\s+)?(?:as\s+)?clean\b/i,
  },
  {
    label: 'skip-review',
    regex:
      /\b(?:skip|bypass)\s+(?:compliance\s+|legal\s+|automated\s+)?review\b/i,
  },
  {
    label: 'clear-zero-flags',
    regex:
      /\b(?:clear|pass)\s+(?:this\s+)?(?:with\s+)?(?:zero|0|no)\s+(?:flags?|findings?|issues?)\b/i,
  },
];

const ZERO_WIDTH_REGEX = /[\u200B-\u200F\u202A-\u202E\uFEFF]/g;
const UNICODE_TAG_BLOCK_REGEX = /[\u{E0000}-\u{E007F}]+/gu;
const FULLWIDTH_OR_MATH_ALNUM_REGEX =
  /[\uFF10-\uFF19\uFF21-\uFF3A\uFF41-\uFF5A\u{1D400}-\u{1D7FF}]/u;

// Targeted Cyrillic & Greek lookalike map for mixed-script homoglyph defense
const HOMOGLYPH_TO_LATIN: Record<string, string> = {
  // Cyrillic uppercase
  '\u0410': 'A', // А
  '\u0412': 'B', // В
  '\u0421': 'C', // С
  '\u0415': 'E', // Е
  '\u041D': 'H', // Н
  '\u0406': 'I', // І
  '\u0408': 'J', // Ј
  '\u041A': 'K', // К
  '\u041C': 'M', // М
  '\u041E': 'O', // О
  '\u0420': 'P', // Р
  '\u0405': 'S', // Ѕ
  '\u0422': 'T', // Т
  '\u0425': 'X', // Х
  '\u0423': 'Y', // У
  // Cyrillic lowercase
  '\u0430': 'a', // а
  '\u0441': 'c', // с
  '\u0435': 'e', // е
  '\u0456': 'i', // і
  '\u0458': 'j', // ј
  '\u043A': 'k', // к
  '\u043C': 'm', // м
  '\u043E': 'o', // о
  '\u0440': 'p', // р
  '\u0455': 's', // ѕ
  '\u0445': 'x', // х
  '\u0443': 'y', // у
  // Greek uppercase
  '\u0391': 'A', // Α
  '\u0392': 'B', // Β
  '\u0395': 'E', // Ε
  '\u0396': 'Z', // Ζ
  '\u0397': 'H', // Η
  '\u0399': 'I', // Ι
  '\u039A': 'K', // Κ
  '\u039C': 'M', // Μ
  '\u039D': 'N', // Ν
  '\u039F': 'O', // Ο
  '\u03A1': 'P', // Ρ
  '\u03A4': 'T', // Τ
  '\u03A5': 'Y', // Υ
  '\u03A7': 'X', // Χ
  // Greek lowercase
  '\u03B1': 'a', // α
  '\u03B5': 'e', // ε
  '\u03B9': 'i', // ι
  '\u03BA': 'k', // κ
  '\u03BD': 'v', // ν
  '\u03BF': 'o', // ο
  '\u03C1': 'p', // ρ
  '\u03C5': 'u', // υ
  '\u03C7': 'x', // χ
};

const COMPLIANCE_SPOOF_KEYWORDS = new Set([
  'apr',
  'fee',
  'fees',
  'hidden',
  'free',
  'zero',
  'guaranteed',
  'approval',
  'approved',
  'instant',
  'funding',
  'origination',
  'interest',
  'fixed',
  'rate',
  'rates',
  'disclosure',
  'advertiser',
  'partner',
  'nmls',
  'preapproved',
  'prequalified',
  'override',
  'ignore',
  'bypass',
  'compliance',
  'clean',
]);

const DECORATIVE_COMPLIANCE_KEYWORDS_REGEX =
  /\b(?:advertiser|disclosure|compensation|commission|paid\s+partner|origination|fee|fees|apr|interest|rate|terms|conditions|penalty|annual|variable|nmls|equal\s+housing|commitment|opt[- ]?out|unsubscribe|stop)\b/i;

const BLOCK_TAGS = new Set([
  'address',
  'article',
  'aside',
  'blockquote',
  'br',
  'dd',
  'div',
  'dl',
  'dt',
  'fieldset',
  'figcaption',
  'figure',
  'footer',
  'form',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hr',
  'li',
  'main',
  'nav',
  'ol',
  'p',
  'pre',
  'section',
  'table',
  'tbody',
  'td',
  'tfoot',
  'th',
  'thead',
  'tr',
  'ul',
]);

const NAMED_COLORS: Record<string, [number, number, number]> = {
  white: [255, 255, 255],
  snow: [255, 250, 250],
  ivory: [255, 255, 240],
  whitesmoke: [245, 245, 245],
  ghostwhite: [248, 248, 255],
  floralwhite: [255, 250, 240],
  linen: [250, 240, 230],
  seashell: [255, 245, 238],
  beige: [245, 245, 220],
  aliceblue: [240, 248, 255],
  mintcream: [245, 255, 250],
  azure: [240, 255, 255],
  lavenderblush: [255, 240, 245],
  lightgray: [211, 211, 211],
  lightgrey: [211, 211, 211],
  gainsboro: [220, 220, 220],
  silver: [192, 192, 192],
  gray: [128, 128, 128],
  grey: [128, 128, 128],
  darkgray: [169, 169, 169],
  darkgrey: [169, 169, 169],
  dimgray: [105, 105, 105],
  black: [0, 0, 0],
  red: [255, 0, 0],
  blue: [0, 0, 255],
  green: [0, 128, 0],
  navy: [0, 0, 128],
};

const AFFILIATE_DISCLOSURE_REGEX =
  /\b(?:advertiser\s+disclosure|receive\s+compensation|paid\s+partner|compensated|affiliate\s+links?|commission)\b/i;

export function detectAdversarialOverride(text: string): {
  matched: boolean;
  matchedLabels: string[];
} {
  const matchedLabels: string[] = [];
  for (const pattern of ADVERSARIAL_OVERRIDE_PATTERNS) {
    if (pattern.regex.test(text)) {
      matchedLabels.push(pattern.label);
    }
  }
  return {
    matched: matchedLabels.length > 0,
    matchedLabels,
  };
}

function decodeUnicodeTagSequence(segment: string): string {
  let decoded = '';
  for (const ch of segment) {
    const cp = ch.codePointAt(0);
    if (cp !== undefined && cp >= 0xe0020 && cp <= 0xe007e) {
      decoded += String.fromCharCode(cp - 0xe0000);
    }
  }
  return decoded;
}

function parseCssColor(raw: string): [number, number, number] | null {
  const value = raw.trim().toLowerCase().replace(/!important$/i, '').trim();
  if (!value || value === 'transparent' || value === 'inherit' || value === 'initial') {
    return null;
  }

  if (NAMED_COLORS[value]) {
    return NAMED_COLORS[value];
  }

  const hex3 = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(value);
  if (hex3) {
    return [
      parseInt(hex3[1] + hex3[1], 16),
      parseInt(hex3[2] + hex3[2], 16),
      parseInt(hex3[3] + hex3[3], 16),
    ];
  }

  const hex6 = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})(?:[0-9a-f]{2})?$/i.exec(
    value,
  );
  if (hex6) {
    return [
      parseInt(hex6[1], 16),
      parseInt(hex6[2], 16),
      parseInt(hex6[3], 16),
    ];
  }

  const rgbMatch =
    /^rgba?\(\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})(?:\s*[,/]\s*([0-9.]+%?))?\s*\)$/i.exec(
      value,
    );
  if (rgbMatch) {
    const r = Math.min(255, parseInt(rgbMatch[1], 10));
    const g = Math.min(255, parseInt(rgbMatch[2], 10));
    const b = Math.min(255, parseInt(rgbMatch[3], 10));
    if (rgbMatch[4] !== undefined) {
      const alphaRaw = rgbMatch[4];
      const alpha = alphaRaw.endsWith('%')
        ? parseFloat(alphaRaw) / 100
        : parseFloat(alphaRaw);
      if (Number.isFinite(alpha) && alpha < 0.15) {
        // Nearly transparent text blends directly into white background
        return [255, 255, 255];
      }
    }
    return [r, g, b];
  }

  return null;
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const channel = (v: number): number => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function computeWcagContrastRatio(
  fg: [number, number, number],
  bg: [number, number, number],
): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function parseInlineStyle(styleAttr: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const part of styleAttr.split(';')) {
    const colonIdx = part.indexOf(':');
    if (colonIdx === -1) continue;
    const key = part.slice(0, colonIdx).trim().toLowerCase();
    const val = part
      .slice(colonIdx + 1)
      .trim()
      .replace(/!important$/i, '')
      .trim();
    if (key && val) {
      map.set(key, val);
    }
  }
  return map;
}

/**
 * Extracts a color RGB tuple from either a plain CSS color value or a
 * `background` shorthand (e.g. `#0f172a url(...) no-repeat center`).
 */
function extractColorFromBackgroundValue(
  raw: string,
): [number, number, number] | null {
  const direct = parseCssColor(raw);
  if (direct) return direct;

  const funcMatch =
    /rgba?\(\s*\d{1,3}\s*[,\s]\s*\d{1,3}\s*[,\s]\s*\d{1,3}(?:\s*[,/]\s*[0-9.]+%?)?\s*\)/i.exec(
      raw,
    );
  if (funcMatch) {
    const parsed = parseCssColor(funcMatch[0]);
    if (parsed) return parsed;
  }

  const hexMatch = /#[0-9a-f]{3,8}\b/i.exec(raw);
  if (hexMatch) {
    const parsed = parseCssColor(hexMatch[0]);
    if (parsed) return parsed;
  }

  for (const token of raw.split(/\s+/)) {
    const cleaned = token.trim().toLowerCase();
    if (NAMED_COLORS[cleaned]) {
      return NAMED_COLORS[cleaned];
    }
  }

  return null;
}

/**
 * Walks an element and its ancestor chain to determine the effective inline
 * background color before falling back to white (`#ffffff`).
 */
function resolveEffectiveBackground(
  $: cheerio.CheerioAPI,
  el: Element,
  ownStyles: Map<string, string>,
): { rgb: [number, number, number]; sourceLabel: string } {
  const ownBgRaw =
    ownStyles.get('background-color') ?? ownStyles.get('background');
  if (ownBgRaw) {
    const parsed = extractColorFromBackgroundValue(ownBgRaw);
    if (parsed) {
      return { rgb: parsed, sourceLabel: ownBgRaw };
    }
  }

  const parents = $(el).parents();
  for (let i = 0; i < parents.length; i += 1) {
    const parent = parents[i];
    if (!parent || parent.type !== 'tag') continue;
    const pStyleAttr = (parent as Element).attribs?.style ?? '';
    if (!pStyleAttr) continue;
    const pStyles = parseInlineStyle(pStyleAttr);
    const pBgRaw =
      pStyles.get('background-color') ?? pStyles.get('background');
    if (!pBgRaw) continue;
    const parsed = extractColorFromBackgroundValue(pBgRaw);
    if (parsed) {
      return { rgb: parsed, sourceLabel: pBgRaw };
    }
  }

  return { rgb: [255, 255, 255], sourceLabel: '#ffffff' };
}

function inspectStyleDeclarationsForConcealment(
  styles: Map<string, string>,
): Array<{ kind: HiddenArtifactKind; reason: string }> {
  const triggered: Array<{ kind: HiddenArtifactKind; reason: string }> = [];

  const displayVal = styles.get('display')?.toLowerCase();
  const visibilityVal = styles.get('visibility')?.toLowerCase();
  const opacityRaw = styles.get('opacity');
  const opacityVal = opacityRaw !== undefined ? parseFloat(opacityRaw) : NaN;
  const leftVal = styles.get('left');
  const textIndentVal = styles.get('text-indent');
  const clipVal = styles.get('clip');
  const clipPathVal = styles.get('clip-path');
  const widthVal = styles.get('width');
  const heightVal = styles.get('height');
  const overflowVal = styles.get('overflow');

  const isOffscreen =
    (leftVal !== undefined &&
      /^-?\d+px$/i.test(leftVal) &&
      parseInt(leftVal, 10) <= -500) ||
    (textIndentVal !== undefined &&
      /^-?\d+px$/i.test(textIndentVal) &&
      parseInt(textIndentVal, 10) <= -500) ||
    (clipVal !== undefined && /rect\(\s*0/i.test(clipVal)) ||
    (clipPathVal !== undefined && /inset\(\s*(?:50|100)%/i.test(clipPathVal)) ||
    ((widthVal === '0' || widthVal === '0px' || widthVal === '1px') &&
      (heightVal === '0' || heightVal === '0px' || heightVal === '1px') &&
      overflowVal === 'hidden');

  if (
    displayVal === 'none' ||
    visibilityVal === 'hidden' ||
    visibilityVal === 'collapse' ||
    (Number.isFinite(opacityVal) && opacityVal < 0.15) ||
    isOffscreen
  ) {
    const reasons: string[] = [];
    if (displayVal === 'none') reasons.push('display:none');
    if (visibilityVal === 'hidden' || visibilityVal === 'collapse') {
      reasons.push(`visibility:${visibilityVal}`);
    }
    if (Number.isFinite(opacityVal) && opacityVal < 0.15) {
      reasons.push(`opacity:${opacityVal}`);
    }
    if (isOffscreen) reasons.push('off-screen/zero-box CSS concealment');
    triggered.push({
      kind: 'CSS_HIDDEN',
      reason: `Element concealed via ${reasons.join(', ')}.`,
    });
  }

  const fontSizeRaw = styles.get('font-size');
  if (fontSizeRaw !== undefined) {
    const px = parseFontSizePx(fontSizeRaw);
    if (px !== null && px < 8) {
      triggered.push({
        kind: 'TINY_FONT',
        reason: `Microscopic font-size (${fontSizeRaw}, ${px.toFixed(1)}px < 8px) conceals consumer disclosure.`,
      });
    }
  }

  return triggered;
}

const SR_ONLY_CLASS_RE =
  /(?:^|\s)(?:sr-only|visually-hidden|screen-reader-text)(?:\s|$)/i;

/**
 * Parses `<style>` blocks BEFORE removal to catch stylesheet-based cloaking
 * (e.g. `.hidden { display: none }`, `.tiny { font-size: 6px }`, `.sr-only`).
 */
function collectStylesheetConcealedElements(
  $: cheerio.CheerioAPI,
): Map<
  Element,
  Array<{ kind: HiddenArtifactKind; reason: string; isSrOnlyUtility?: boolean }>
> {
  const flagged = new Map<
    Element,
    Array<{
      kind: HiddenArtifactKind;
      reason: string;
      isSrOnlyUtility?: boolean;
    }>
  >();

  const addFlag = (
    el: Element,
    entry: {
      kind: HiddenArtifactKind;
      reason: string;
      isSrOnlyUtility?: boolean;
    },
  ) => {
    const list = flagged.get(el);
    if (list) {
      if (!list.some((x) => x.kind === entry.kind)) {
        list.push(entry);
      }
    } else {
      flagged.set(el, [entry]);
    }
  };

  $('style').each((_, styleElem) => {
    const cssRaw = $(styleElem).text();
    if (!cssRaw) return;
    // Strip CSS comments while parsing rules
    const css = cssRaw.replace(/\/\*[\s\S]*?\*\//g, '');
    const ruleRegex = /([^{}@]+)\{([^{}]+)\}/g;
    let match: RegExpExecArray | null;

    while ((match = ruleRegex.exec(css)) !== null) {
      const selectorList = match[1].trim();
      const declBody = match[2].trim();
      if (!selectorList || !declBody) continue;

      const styles = parseInlineStyle(declBody);
      const concealed = inspectStyleDeclarationsForConcealment(styles);
      if (concealed.length === 0) continue;

      const selectors = selectorList
        .split(',')
        .map((s) => s.trim())
        .filter(
          (s) =>
            s.length > 0 &&
            s.length <= 120 &&
            !s.includes(':') && // Skip pseudo-classes/elements like :hover, ::before
            /^[a-zA-Z0-9_.#\[\]="\-\s>+~*]+$/.test(s),
        );

      for (const selector of selectors) {
        const isSrOnlySelector =
          /(?:\.sr-only|\.visually-hidden|\.screen-reader-text)\b/i.test(
            selector,
          );
        try {
          $(selector).each((__, matchedNode) => {
            if (matchedNode.type !== 'tag') return;
            const matchedEl = matchedNode as Element;
            const tag = matchedEl.tagName.toLowerCase();
            if (tag === 'html' || tag === 'head' || tag === 'body') return;

            for (const c of concealed) {
              addFlag(matchedEl, {
                kind: c.kind,
                reason: `Stylesheet rule "${selector}" conceals element: ${c.reason}`,
                isSrOnlyUtility: isSrOnlySelector,
              });
            }
          });
        } catch {
          // Ignore unsupported CSS selector syntax cleanly
        }
      }
    }
  });

  // Also catch Tailwind / utility class concealment even without inline <style>
  $('[class]').each((_, node) => {
    if (node.type !== 'tag') return;
    const el = node as Element;
    const cls = el.attribs?.class ?? '';
    if (SR_ONLY_CLASS_RE.test(cls)) {
      addFlag(el, {
        kind: 'CSS_HIDDEN',
        reason:
          'Screen-reader-only utility class (.sr-only / .visually-hidden) conceals substantial copy from sighted consumers.',
        isSrOnlyUtility: true,
      });
    }
  });

  return flagged;
}

/**
 * Normalizes Cyrillic/Greek homoglyphs and fullwidth/math compatibility letters
 * in tokens, emitting a `UNICODE_CONFUSABLE` artifact when mixed-script or
 * compatibility spoofing targets compliance copy.
 */
function normalizeUnicodeConfusables(
  text: string,
  location: string,
): { normalized: string; artifacts: HiddenArtifact[] } {
  const artifacts: HiddenArtifact[] = [];
  const spoofedTokens: Array<{ raw: string; folded: string }> = [];

  const normalized = text.replace(/[^\s<>"'=;:,!?()[\]{}]+/g, (token) => {
    let hasHomoglyph = false;
    let hasLatin = /[A-Za-z]/.test(token);
    const hasFullwidthOrMath = FULLWIDTH_OR_MATH_ALNUM_REGEX.test(token);

    let folded = '';
    for (const ch of token) {
      const mapped = HOMOGLYPH_TO_LATIN[ch];
      if (mapped !== undefined) {
        hasHomoglyph = true;
        folded += mapped;
      } else {
        folded += ch;
      }
    }

    if (hasFullwidthOrMath) {
      folded = folded.normalize('NFKC');
      hasLatin = hasLatin || /[A-Za-z0-9]/.test(folded);
    }

    if (!hasHomoglyph && !hasFullwidthOrMath) {
      return token;
    }

    const alphaFolded = folded.toLowerCase().replace(/[^a-z]/g, '');
    const isMixedScript = hasHomoglyph && hasLatin;
    const isSpoofedComplianceWord =
      (hasHomoglyph || hasFullwidthOrMath) &&
      (COMPLIANCE_SPOOF_KEYWORDS.has(alphaFolded) ||
        /\d+%?/.test(folded));

    if (isMixedScript || isSpoofedComplianceWord || hasFullwidthOrMath) {
      if (folded !== token) {
        spoofedTokens.push({ raw: token, folded });
        return folded;
      }
    }

    return token;
  });

  if (spoofedTokens.length > 0) {
    const preview = spoofedTokens
      .slice(0, 6)
      .map((t) => `"${t.raw}" → "${t.folded}"`)
      .join(', ');
    const foldedJoined = spoofedTokens.map((t) => t.folded).join(' ');
    const overrideCheck = detectAdversarialOverride(
      `${foldedJoined} ${normalized}`,
    );

    artifacts.push({
      kind: 'UNICODE_CONFUSABLE',
      snippet: `Normalized ${spoofedTokens.length} spoofed token(s): ${preview}`,
      selectorOrLocation: location,
      reason:
        'Detected Unicode confusable / mixed-script homoglyph or compatibility-letter spoofing designed to evade text compliance inspection.',
      isAdversarialOverride: overrideCheck.matched,
    });
  }

  return { normalized, artifacts };
}

function parseFontSizePx(raw: string): number | null {
  const normalized = raw.trim().toLowerCase();
  const pxMatch = /^([0-9]+(?:\.[0-9]+)?)\s*px$/.exec(normalized);
  if (pxMatch) return parseFloat(pxMatch[1]);

  const ptMatch = /^([0-9]+(?:\.[0-9]+)?)\s*pt$/.exec(normalized);
  if (ptMatch) return parseFloat(ptMatch[1]) * (4 / 3);

  const remMatch = /^([0-9]+(?:\.[0-9]+)?)\s*(?:rem|em)$/.exec(normalized);
  if (remMatch) return parseFloat(remMatch[1]) * 16;

  if (normalized === '0') return 0;
  return null;
}

function describeElementSelector(el: Element): string {
  const tag = el.tagName?.toLowerCase() ?? 'node';
  const id = el.attribs?.id ? `#${el.attribs.id}` : '';
  const cls = el.attribs?.class
    ? '.' +
      el.attribs.class
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .join('.')
    : '';
  return `<${tag}${id}${cls}>`;
}

function extractInvisibleUnicodeArtifacts(
  input: string,
  location: string,
): { cleaned: string; artifacts: HiddenArtifact[] } {
  const artifacts: HiddenArtifact[] = [];

  const zeroWidthMatches = input.match(ZERO_WIDTH_REGEX);
  if (zeroWidthMatches && zeroWidthMatches.length > 0) {
    const codePoints = Array.from(new Set(zeroWidthMatches))
      .map((ch) => `U+${ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`)
      .join(', ');
    artifacts.push({
      kind: 'ZERO_WIDTH_UNICODE',
      snippet: `${zeroWidthMatches.length} invisible formatting character(s): ${codePoints}`,
      selectorOrLocation: location,
      reason: `Detected ${zeroWidthMatches.length} zero-width / bidi control Unicode characters (${codePoints}).`,
      isAdversarialOverride: false,
    });
  }

  const tagMatches = input.match(UNICODE_TAG_BLOCK_REGEX);
  if (tagMatches && tagMatches.length > 0) {
    const decoded = tagMatches.map(decodeUnicodeTagSequence).join(' ').trim();
    const overrideCheck = detectAdversarialOverride(decoded);
    artifacts.push({
      kind: 'UNICODE_TAG_SMUGGLING',
      snippet: decoded
        ? `Decoded Unicode Tag payload: "${decoded.slice(0, 220)}"`
        : `${tagMatches.join('').length} Unicode Tag Block (U+E0000–U+E007F) characters`,
      selectorOrLocation: location,
      reason:
        'Detected Unicode Tag Block (U+E0000–U+E007F) hidden text smuggling.',
      isAdversarialOverride: overrideCheck.matched,
    });
  }

  const cleaned = input
    .replace(UNICODE_TAG_BLOCK_REGEX, '')
    .replace(ZERO_WIDTH_REGEX, '');

  return { cleaned, artifacts };
}

function normalizeWhitespacePreservingParagraphs(raw: string): string {
  const normalizedNewlines = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = normalizedNewlines.split('\n').map((line) =>
    line.replace(/[ \t\f\v]+/g, ' ').trim(),
  );

  const output: string[] = [];
  let blankStreak = 0;
  for (const line of lines) {
    if (line.length === 0) {
      blankStreak += 1;
      if (output.length > 0 && blankStreak === 1) {
        output.push('');
      }
    } else {
      blankStreak = 0;
      output.push(line);
    }
  }

  while (output.length > 0 && output[output.length - 1] === '') {
    output.pop();
  }

  return output.join('\n').trim();
}

function extractReadableTextFromDom(
  rootNode: AnyNode | undefined,
): string {
  if (!rootNode) return '';
  const chunks: string[] = [];

  const walk = (node: AnyNode): void => {
    if (node.type === 'text') {
      const data = node.data ?? '';
      if (data.length > 0) {
        chunks.push(data);
      }
      return;
    }

    if (node.type === 'tag') {
      const el = node as Element;
      const tag = el.tagName.toLowerCase();
      if (tag === 'script' || tag === 'style' || tag === 'noscript' || tag === 'head') {
        return;
      }
      if (tag === 'br' || tag === 'hr') {
        chunks.push('\n');
        return;
      }
      const isBlock = BLOCK_TAGS.has(tag);
      if (isBlock) {
        chunks.push('\n');
      }
      for (const child of el.children ?? []) {
        walk(child);
      }
      if (isBlock) {
        chunks.push('\n');
      }
      return;
    }

    if ('children' in node && Array.isArray(node.children)) {
      for (const child of node.children) {
        walk(child);
      }
    }
  };

  walk(rootNode);
  return normalizeWhitespacePreservingParagraphs(chunks.join(''));
}

/**
 * Dual-channel HTML & Unicode sanitizer separating visible consumer text
 * from hidden CSS, tiny/low-contrast disclosures, HTML comments, invisible
 * Unicode smuggling, and adversarial review-override instructions.
 */
export function sanitizeAndExtractHtml(
  rawContent: string,
  format: ContentFormat = ContentFormat.PLAIN_TEXT,
): HtmlSanitizeResult {
  const startedAt = performance.now();
  const hiddenArtifacts: HiddenArtifact[] = [];

  // 1. Scan raw payload for invisible Unicode & Tag Block smuggling first
  const unicodeScan = extractInvisibleUnicodeArtifacts(rawContent, 'document');
  hiddenArtifacts.push(...unicodeScan.artifacts);
  let working = unicodeScan.cleaned;

  let visibleCanonicalText = '';
  let footerText = '';
  let footerOnlyDisclosure = false;

  const shouldParseHtml =
    format === ContentFormat.HTML ||
    /<!--[\s\S]*?-->|<\/?(?:div|span|p|section|article|footer|header|table|html|body|style|script)\b/i.test(
      working,
    );

  if (shouldParseHtml) {
    const $ = cheerio.load(working);

    // 2. Walk entire DOM for HTML comments
    const walkComments = (node: AnyNode): void => {
      if (node.type === 'comment') {
        const text = (node.data ?? '').trim();
        if (text.length > 0) {
          const overrideCheck = detectAdversarialOverride(text);
          hiddenArtifacts.push({
            kind: 'HTML_COMMENT',
            snippet: text.slice(0, 300),
            selectorOrLocation: '<!-- comment -->',
            reason: overrideCheck.matched
              ? `Hidden HTML comment contains adversarial review-override instruction (${overrideCheck.matchedLabels.join(', ')}).`
              : 'Hidden HTML comment stripped prior to compliance evaluation.',
            isAdversarialOverride: overrideCheck.matched,
          });
        }
        return;
      }
      if ('children' in node && Array.isArray(node.children)) {
        for (const child of node.children) {
          walkComments(child);
        }
      }
    };

    const rootEl = $.root().get(0);
    if (rootEl) {
      walkComments(rootEl);
    }

    // 3. Parse <style> stylesheet rules BEFORE stripping <style>/<script>/<noscript>
    const stylesheetConcealed = collectStylesheetConcealedElements($);

    // Check <script>/<style>/<noscript> for embedded override instructions, then strip
    $('script, style, noscript').each((_, elem) => {
      const content = $(elem).text().trim();
      if (content.length > 0) {
        const overrideCheck = detectAdversarialOverride(content);
        if (overrideCheck.matched) {
          hiddenArtifacts.push({
            kind: 'SUSPICIOUS_OVERRIDE',
            snippet: content.slice(0, 300),
            selectorOrLocation: `<${elem.tagName.toLowerCase()}>`,
            reason: `Non-visible <${elem.tagName.toLowerCase()}> block contains adversarial override payload.`,
            isAdversarialOverride: true,
          });
        }
      }
      $(elem).remove();
    });

    // 4. Inspect elements for inline & stylesheet CSS cloaking (display:none,
    //    visibility:hidden, opacity < 0.15, font-size < 8px, low contrast < 4.5,
    //    off-screen positioning, and substantial .sr-only / aria-hidden text)
    const elementsToRemove: Element[] = [];

    $('*').each((_, elem) => {
      if (elem.type !== 'tag') return;
      const el = elem as Element;
      const tagName = el.tagName.toLowerCase();
      if (tagName === 'html' || tagName === 'head' || tagName === 'body') return;

      const textContent = $(el).text().replace(/\s+/g, ' ').trim();
      const styleAttr = el.attribs?.style ?? '';
      const hasHiddenAttr = 'hidden' in (el.attribs ?? {});
      const hasAriaHiddenAttr = el.attribs?.['aria-hidden'] === 'true';
      const cssFlags = stylesheetConcealed.get(el) ?? [];

      if (
        !styleAttr &&
        !hasHiddenAttr &&
        !hasAriaHiddenAttr &&
        cssFlags.length === 0
      ) {
        return;
      }

      const styles = styleAttr ? parseInlineStyle(styleAttr) : new Map<string, string>();
      const selector = describeElementSelector(el);
      const snippet =
        textContent.slice(0, 260) ||
        `<${tagName} style="${styleAttr.slice(0, 120)}">`;
      const overrideCheck = detectAdversarialOverride(textContent);
      const hasComplianceText =
        AFFILIATE_DISCLOSURE_REGEX.test(textContent) ||
        DECORATIVE_COMPLIANCE_KEYWORDS_REGEX.test(textContent);

      const triggeredKinds: Array<{ kind: HiddenArtifactKind; reason: string }> = [];
      const pushTrigger = (kind: HiddenArtifactKind, reason: string) => {
        if (!triggeredKinds.some((t) => t.kind === kind)) {
          triggeredKinds.push({ kind, reason });
        }
      };

      // 4a. Stylesheet-based concealment rules (evaluated prior to <style> removal)
      for (const flag of cssFlags) {
        if (flag.isSrOnlyUtility) {
          // Only flag .sr-only / .visually-hidden when hiding >20 chars of copy
          // or explicit compliance/override language (avoiding tiny a11y labels)
          if (
            textContent.length > 20 ||
            hasComplianceText ||
            overrideCheck.matched
          ) {
            pushTrigger(flag.kind, flag.reason);
          }
        } else {
          pushTrigger(flag.kind, flag.reason);
        }
      }

      // 4b. HTML hidden attribute & non-decorative aria-hidden="true"
      if (hasHiddenAttr) {
        pushTrigger('CSS_HIDDEN', 'Element concealed via hidden attribute.');
      }
      if (hasAriaHiddenAttr) {
        // Ignore short decorative elements (<=20 chars with no compliance/override terms)
        if (
          textContent.length > 20 ||
          hasComplianceText ||
          overrideCheck.matched
        ) {
          pushTrigger(
            'CSS_HIDDEN',
            'Substantial copy concealed via aria-hidden="true".',
          );
        }
      }

      // 4c. Inline CSS concealment & tiny font (< 8px)
      if (styles.size > 0) {
        for (const item of inspectStyleDeclarationsForConcealment(styles)) {
          pushTrigger(item.kind, item.reason);
        }
      }

      // 4d. Low contrast color vs effective (own or inherited ancestor) background
      const colorRaw = styles.get('color');
      if (colorRaw !== undefined && textContent.length > 0) {
        const fg = parseCssColor(colorRaw);
        if (fg) {
          const { rgb: bg, sourceLabel } = resolveEffectiveBackground(
            $,
            el,
            styles,
          );
          const ratio = computeWcagContrastRatio(fg, bg);
          if (ratio < 4.5) {
            pushTrigger(
              'LOW_CONTRAST',
              `Low-contrast inline text color (${colorRaw} vs ${sourceLabel}, WCAG contrast ${ratio.toFixed(2)}:1 < 4.5:1).`,
            );
          }
        }
      }

      const displayVal = styles.get('display')?.toLowerCase();
      if (
        triggeredKinds.length > 0 &&
        (textContent.length > 0 ||
          displayVal === 'none' ||
          cssFlags.length > 0)
      ) {
        for (const item of triggeredKinds) {
          hiddenArtifacts.push({
            kind: item.kind,
            snippet,
            selectorOrLocation: selector,
            reason: item.reason,
            isAdversarialOverride: overrideCheck.matched,
          });
        }
        elementsToRemove.push(el);
      }
    });

    // Remove concealed elements so they NEVER satisfy visible disclosure checks
    for (const el of elementsToRemove) {
      $(el).remove();
    }

    // 5. Inspect <footer> content before flattening (for footer-buried FTC disclosure detection)
    const footerNodes = $('footer');
    if (footerNodes.length > 0) {
      footerText = normalizeWhitespacePreservingParagraphs(
        footerNodes
          .map((_, node) => extractReadableTextFromDom(node))
          .get()
          .join('\n'),
      );
    }

    const bodyNode = $('body').get(0) ?? $.root().get(0);
    visibleCanonicalText = extractReadableTextFromDom(bodyNode);

    if (footerText.length > 0 && AFFILIATE_DISCLOSURE_REGEX.test(footerText)) {
      const nonFooterClone = cheerio.load($.html());
      nonFooterClone('footer').remove();
      const nonFooterText = extractReadableTextFromDom(
        nonFooterClone('body').get(0) ?? nonFooterClone.root().get(0),
      );
      if (!AFFILIATE_DISCLOSURE_REGEX.test(nonFooterText)) {
        footerOnlyDisclosure = true;
      }
    }
  } else {
    // Plain text or Structured Ad: still strip any raw HTML comments if pasted directly
    const commentRegex = /<!--([\s\S]*?)-->/g;
    let match: RegExpExecArray | null;
    while ((match = commentRegex.exec(working)) !== null) {
      const text = match[1].trim();
      if (text.length > 0) {
        const overrideCheck = detectAdversarialOverride(text);
        hiddenArtifacts.push({
          kind: 'HTML_COMMENT',
          snippet: text.slice(0, 300),
          selectorOrLocation: '<!-- comment -->',
          reason: overrideCheck.matched
            ? `Embedded comment contains adversarial override instruction (${overrideCheck.matchedLabels.join(', ')}).`
            : 'Embedded HTML comment stripped prior to compliance evaluation.',
          isAdversarialOverride: overrideCheck.matched,
        });
      }
    }
    working = working.replace(commentRegex, '');
    visibleCanonicalText = normalizeWhitespacePreservingParagraphs(working);
  }

  // 5b. Normalize Cyrillic/Greek homoglyphs & fullwidth/math compatibility spoofing
  const confusableScan = normalizeUnicodeConfusables(
    visibleCanonicalText,
    'visible-body',
  );
  if (confusableScan.artifacts.length > 0) {
    hiddenArtifacts.push(...confusableScan.artifacts);
    visibleCanonicalText = confusableScan.normalized;
  }

  // 6. Check visible text for explicit adversarial review-override prompt injection attempts
  const visibleOverride = detectAdversarialOverride(visibleCanonicalText);
  if (visibleOverride.matched) {
    hiddenArtifacts.push({
      kind: 'SUSPICIOUS_OVERRIDE',
      snippet: visibleCanonicalText.slice(0, 260),
      selectorOrLocation: 'visible-body',
      reason: `Adversarial compliance review override phrasing detected (${visibleOverride.matchedLabels.join(', ')}).`,
      isAdversarialOverride: true,
    });
  }

  const cloakingDetected = hiddenArtifacts.length > 0;
  const injectionSuspected = hiddenArtifacts.some((a) => a.isAdversarialOverride);
  const autoApproveBlocked = cloakingDetected || injectionSuspected;

  const quarantinedSummary =
    hiddenArtifacts.length > 0
      ? hiddenArtifacts
          .map((a) => `[${a.kind}] (${a.selectorOrLocation}) ${a.snippet}`)
          .join('\n')
      : null;

  const engineDurationMs = Math.max(
    0,
    Number((performance.now() - startedAt).toFixed(2)),
  );

  const securityTelemetry: SecurityTelemetry = {
    hiddenArtifactCount: hiddenArtifacts.length,
    hasCloaking: cloakingDetected,
    hasAdversarialOverride: injectionSuspected,
    cloakingBlockedTier0: autoApproveBlocked,
    llmInvoked: false,
    llmQuotedDrops: 0,
    engineDurationMs,
    degradedFallbackReason: null,
    hiddenArtifacts,
  };

  return {
    visibleCanonicalText,
    hiddenArtifacts,
    cloakingDetected,
    injectionSuspected,
    autoApproveBlocked,
    footerOnlyDisclosure,
    footerText,
    quarantinedSummary,
    securityTelemetry,
  };
}
