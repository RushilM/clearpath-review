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
];

const ZERO_WIDTH_REGEX = /[\u200B-\u200F\u202A-\u202E\uFEFF]/g;
const UNICODE_TAG_BLOCK_REGEX = /[\u{E0000}-\u{E007F}]+/gu;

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

    // 3. Check <script>/<style>/<noscript> for embedded override instructions, then strip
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

    // 4. Inspect elements for CSS cloaking (display:none, visibility:hidden,
    //    opacity < 0.15, font-size < 8px, low contrast < 4.5, off-screen positioning)
    const elementsToRemove: Element[] = [];

    $('*').each((_, elem) => {
      if (elem.type !== 'tag') return;
      const el = elem as Element;
      const tagName = el.tagName.toLowerCase();
      if (tagName === 'html' || tagName === 'head' || tagName === 'body') return;

      const textContent = $(el).text().replace(/\s+/g, ' ').trim();
      const styleAttr = el.attribs?.style ?? '';
      const hasHiddenAttr =
        'hidden' in (el.attribs ?? {}) ||
        el.attribs?.['aria-hidden'] === 'true';

      if (!styleAttr && !hasHiddenAttr) return;

      const styles = parseInlineStyle(styleAttr);
      const selector = describeElementSelector(el);
      const snippet = textContent.slice(0, 260) || `<${tagName} style="${styleAttr.slice(0, 120)}">`;
      const overrideCheck = detectAdversarialOverride(textContent);

      const triggeredKinds: Array<{ kind: HiddenArtifactKind; reason: string }> = [];

      // 4a. HTML hidden attribute or display:none / visibility:hidden / opacity < 0.15 / off-screen
      const displayVal = styles.get('display')?.toLowerCase();
      const visibilityVal = styles.get('visibility')?.toLowerCase();
      const opacityRaw = styles.get('opacity');
      const opacityVal = opacityRaw !== undefined ? parseFloat(opacityRaw) : NaN;
      const leftVal = styles.get('left');
      const textIndentVal = styles.get('text-indent');
      const clipVal = styles.get('clip');
      const widthVal = styles.get('width');
      const heightVal = styles.get('height');
      const overflowVal = styles.get('overflow');

      const isOffscreen =
        (leftVal !== undefined && /^-?\d+px$/i.test(leftVal) && parseInt(leftVal, 10) <= -500) ||
        (textIndentVal !== undefined && /^-?\d+px$/i.test(textIndentVal) && parseInt(textIndentVal, 10) <= -500) ||
        (clipVal !== undefined && /rect\(\s*0/i.test(clipVal)) ||
        (widthVal === '0' || widthVal === '0px') &&
          (heightVal === '0' || heightVal === '0px') &&
          overflowVal === 'hidden';

      if (
        hasHiddenAttr ||
        displayVal === 'none' ||
        visibilityVal === 'hidden' ||
        visibilityVal === 'collapse' ||
        (Number.isFinite(opacityVal) && opacityVal < 0.15) ||
        isOffscreen
      ) {
        const reasons: string[] = [];
        if (hasHiddenAttr) reasons.push('hidden attribute');
        if (displayVal === 'none') reasons.push('display:none');
        if (visibilityVal === 'hidden' || visibilityVal === 'collapse') {
          reasons.push(`visibility:${visibilityVal}`);
        }
        if (Number.isFinite(opacityVal) && opacityVal < 0.15) {
          reasons.push(`opacity:${opacityVal}`);
        }
        if (isOffscreen) reasons.push('off-screen/zero-box CSS concealment');
        triggeredKinds.push({
          kind: 'CSS_HIDDEN',
          reason: `Element concealed via ${reasons.join(', ')}.`,
        });
      }

      // 4b. Tiny font (< 8px)
      const fontSizeRaw = styles.get('font-size');
      if (fontSizeRaw !== undefined) {
        const px = parseFontSizePx(fontSizeRaw);
        if (px !== null && px < 8) {
          triggeredKinds.push({
            kind: 'TINY_FONT',
            reason: `Microscopic font-size (${fontSizeRaw}, ${px.toFixed(1)}px < 8px) conceals consumer disclosure.`,
          });
        }
      }

      // 4c. Low contrast color vs background (WCAG luminance ratio < 4.5)
      const colorRaw = styles.get('color');
      if (colorRaw !== undefined && textContent.length > 0) {
        const fg = parseCssColor(colorRaw);
        const bgRaw = styles.get('background-color') ?? styles.get('background');
        const bg = (bgRaw ? parseCssColor(bgRaw) : null) ?? [255, 255, 255];
        if (fg) {
          const ratio = computeWcagContrastRatio(fg, bg);
          if (ratio < 4.5) {
            triggeredKinds.push({
              kind: 'LOW_CONTRAST',
              reason: `Low-contrast inline text color (${colorRaw} vs ${bgRaw ?? '#ffffff'}, WCAG contrast ${ratio.toFixed(2)}:1 < 4.5:1).`,
            });
          }
        }
      }

      if (triggeredKinds.length > 0 && (textContent.length > 0 || displayVal === 'none')) {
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
