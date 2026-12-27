// ============================================================================
// ClearPath Review — UI-Safe Copy Rewrite Guard & Partner Display URL Formatter
// Shared across PreFlightInspector, WorkbenchClient, FindingsRail, Affiliates,
// and the external Zero-Trust Partner Portal.
// ============================================================================

/**
 * Matches reviewer coaching / imperative instructions (e.g., "Strip hidden...",
 * "Change subject...", "Schedule SMS...", "Sync advertised rates...") that must
 * NEVER be pasted directly into customer-facing marketing copy.
 */
const COACHING_INSTRUCTION_PREFIX =
  /^(?:Remove|Add|Include|Replace|Enable|Clarify|Ensure|Avoid|Disclose|Move|Provide|Use|State|Update|Review|Verify|Strip|Delete|Insert|Check|Keep|Limit|Specify|Place|Append|Confirm|Show|Display|Link|Require|Change|Schedule|Shorten|Sync)\b/i;

/**
 * Returns true only when `suggestedFix` is drop-in consumer-facing copy rather
 * than a reviewer instruction / remediation directive.
 */
export function isDirectCopyReplacement(
  suggestedFix?: string | null,
): boolean {
  if (!suggestedFix) return false;
  const trimmed = suggestedFix.trim();
  if (!trimmed) return false;
  return !COACHING_INSTRUCTION_PREFIX.test(trimmed);
}

const DISPLAY_PARTNER_URLS_BY_SLUG: Record<string, string> = {
  'fastloans-review': 'https://fastloansreview.io/clearpath-personal-loans',
  'ratepulse-loans': 'https://ratepulsefinancial.com/personal-loans/clearpath',
  'homescore-mortgage': 'https://homescorecompare.com/clearpath-mortgage',
  'creditwisely-loans': 'https://creditwisely.com/reviews/clearpath-personal-loans',
  'creditmatch-cards': 'https://creditmatchdaily.com/cards/clearpath-cashback',
  'creditmatchdaily': 'https://creditmatchdaily.com/cards/clearpath-cashback',
};

const MOCK_AFFILIATE_SLUG_RE =
  /\/mock-affiliates\/([a-z0-9][a-z0-9-]{0,63})\/?(?:[?#].*)?$/i;

/**
 * Translates internal self-hosted `/mock-affiliates/<slug>` demo paths (relative
 * or absolute) into realistic external partner URLs for user-facing surfaces,
 * while leaving genuine external URLs untouched.
 */
export function formatDisplayPartnerUrl(url?: string | null): string {
  if (!url) return '';
  const trimmed = url.trim();
  if (!trimmed) return '';

  const match = MOCK_AFFILIATE_SLUG_RE.exec(trimmed);
  if (match) {
    const slug = match[1].toLowerCase();
    return (
      DISPLAY_PARTNER_URLS_BY_SLUG[slug] ??
      `https://${slug.replace(/-/g, '')}.com/clearpath`
    );
  }

  return trimmed;
}
