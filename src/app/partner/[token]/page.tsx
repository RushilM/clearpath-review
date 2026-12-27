'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { toast } from 'sonner';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  Info,
  Plus,
} from 'lucide-react';
import {
  ASSET_STATUS_LABELS,
  Channel,
  ContentFormat,
  DRIFT_TYPE_LABELS,
  PRODUCT_LABELS,
  Product,
  SEVERITY_RANK,
  type Severity,
} from '@/lib/domain/enums';
import {
  formatDisplayPartnerUrl,
  isDirectCopyReplacement,
} from '@/lib/domain/rewrite-guard';
import type {
  AnalyzeResultDTO,
  PartnerPortalDTO,
  PartnerPortalPlacementDTO,
  RateCardEntryDTO,
} from '@/lib/domain/types';
import {
  cn,
  formatApr,
  formatAprRange,
  formatCurrency,
  formatRelativeTime,
  shortHash,
} from '@/lib/utils';
import {
  Button,
  FieldLabel,
  Input,
  StatusDot,
  Textarea,
  getAssetStatusDotTone,
  getSeverityDotTone,
} from '@/components/ui';

interface SubmissionConfirmation {
  assetId: string;
  assetCode: string;
  newVersionNumber: number;
  contentSha256?: string;
  riskScore?: number;
  status?: string;
  findingsCount?: number;
  driftResolved?: boolean;
  submittedAt: string;
}

type PartnerPortalPlacementWithSanitized = PartnerPortalPlacementDTO & {
  canonicalText?: string | null;
  rawContent?: string | null;
  hadHiddenMarkup?: boolean;
};

type PartnerPortalResponse = Omit<PartnerPortalDTO, 'placements'> & {
  placements: PartnerPortalPlacementWithSanitized[];
};

const HTML_COMMENT_RE = /<!--[\s\S]*?-->/;
const HIDDEN_STYLE_RE =
  /display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\.[0-1]\d*)?(?:[;\s"']|$)|font-size\s*:\s*[0-7](?:\.\d+)?px/i;
const HTML_TAG_RE =
  /<\/?(?:html|head|body|article|section|div|span|p|h[1-6]|header|footer|main|style|script|table|tr|td|ul|ol|li|a|small|strong|em|br)\b[^>]*>/i;

function sanitizeDisplayUrls(text: string): string {
  return text.replace(
    /(?:https?:\/\/[^\s/]+)?\/mock-affiliates\/([a-z0-9][a-z0-9-]{0,63})/gi,
    (match) => formatDisplayPartnerUrl(match),
  );
}

function stripHtmlFallback(rawHtml: string): string {
  if (typeof window !== 'undefined' && typeof DOMParser !== 'undefined') {
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(rawHtml, 'text/html');
      const removable = doc.querySelectorAll('script, style, noscript');
      removable.forEach((el) => el.remove());

      const allElements = Array.from(doc.body.querySelectorAll('*'));
      for (const el of allElements) {
        const inlineStyle = el.getAttribute('style') ?? '';
        if (
          HIDDEN_STYLE_RE.test(inlineStyle) ||
          el.hasAttribute('hidden') ||
          el.getAttribute('aria-hidden') === 'true'
        ) {
          el.remove();
        }
      }

      const blocks = Array.from(
        doc.body.querySelectorAll('h1, h2, h3, h4, h5, h6, p, li, footer'),
      )
        .map((el) => (el.textContent ?? '').replace(/\s+/g, ' ').trim())
        .filter(Boolean);

      if (blocks.length > 0) {
        return Array.from(new Set(blocks)).join('\n\n');
      }

      const fallbackText = (doc.body.textContent ?? '')
        .replace(/\s+/g, ' ')
        .trim();
      if (fallbackText) return fallbackText;
    } catch {
      // Fall through to regex sanitization
    }
  }

  return rawHtml
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(
      /<([a-z0-9]+)[^>]*style\s*=\s*["'][^"']*(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\.[0-1]\d*)?|font-size\s*:\s*[0-7](?:\.\d+)?px)[^"']*["'][^>]*>[\s\S]*?<\/\1>/gi,
      ' ',
    )
    .replace(/<\/(?:p|div|section|article|h[1-6]|li|footer|header|br)>/gi, '\n\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function resolveEditorCopy(
  placement: PartnerPortalPlacementWithSanitized,
): { copy: string; hadHiddenMarkup: boolean } {
  const rawSource = placement.rawContent ?? placement.currentCopy ?? '';
  const rawHasHiddenMarkup =
    HTML_COMMENT_RE.test(rawSource) || HIDDEN_STYLE_RE.test(rawSource);
  const rawHasHtml = HTML_TAG_RE.test(rawSource);

  const apiCanonical =
    typeof placement.canonicalText === 'string'
      ? placement.canonicalText.trim()
      : '';

  const copy =
    apiCanonical.length > 0 && !HTML_TAG_RE.test(apiCanonical)
      ? apiCanonical
      : rawHasHtml || rawHasHiddenMarkup
        ? stripHtmlFallback(rawSource)
        : rawSource;

  const hadHiddenMarkup =
    Boolean(placement.hadHiddenMarkup) || rawHasHiddenMarkup;

  return { copy, hadHiddenMarkup };
}

function formatRateStripSummary(rc: RateCardEntryDTO): string {
  const rateText =
    rc.product === Product.CREDIT_CARD && rc.introApr !== null
      ? `${formatApr(rc.introApr, 0)} intro (${rc.introMonths ?? 0} mo) · ${formatAprRange(rc.minApr, rc.maxApr)}`
      : rc.product === Product.MORTGAGE_PREQUAL
        ? `${formatApr(rc.baseRate)} rate / ${formatApr(rc.minApr)} APR`
        : formatAprRange(rc.minApr, rc.maxApr);

  const paymentText =
    rc.repMonthlyPayment !== null
      ? ` · ${formatCurrency(rc.repMonthlyPayment, { decimals: 2 })}/mo rep. payment`
      : '';

  return `${rateText}${paymentText}`;
}

export default function ScopedPartnerPortalPage() {
  const params = useParams<{ token: string }>();
  const token = typeof params?.token === 'string' ? params.token : '';

  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [portal, setPortal] = React.useState<PartnerPortalResponse | null>(null);

  const [selectedAssetId, setSelectedAssetId] = React.useState<string | null>(
    null,
  );
  const [draftCopy, setDraftCopy] = React.useState('');
  const [hiddenMarkupStripped, setHiddenMarkupStripped] = React.useState(false);
  const [submitterEmail, setSubmitterEmail] = React.useState('');
  const [submitNote, setSubmitNote] = React.useState('');

  const [liveAnalysis, setLiveAnalysis] =
    React.useState<AnalyzeResultDTO | null>(null);
  const [liveAnalysisAssetId, setLiveAnalysisAssetId] = React.useState<
    string | null
  >(null);
  const lastAnalyzedAssetIdRef = React.useRef<string | null>(null);
  const [analyzing, setAnalyzing] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [confirmation, setConfirmation] =
    React.useState<SubmissionConfirmation | null>(null);

  const loadPortal = React.useCallback(
    async (signal?: AbortSignal) => {
      if (!token) return;
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/partner/${encodeURIComponent(token)}`, {
          cache: 'no-store',
          signal,
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          throw new Error(
            body.error ||
              (res.status === 404
                ? 'This partner correction link is invalid or expired.'
                : `Unable to load partner portal (HTTP ${res.status})`),
          );
        }
        const data = (await res.json()) as PartnerPortalResponse;
        setPortal(data);
        const firstPlacement = data.placements[0] ?? null;
        if (firstPlacement) {
          setSelectedAssetId((prev) =>
            prev && data.placements.some((p) => p.assetId === prev)
              ? prev
              : firstPlacement.assetId,
          );
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to load partner correction portal.',
        );
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [token],
  );

  React.useEffect(() => {
    const controller = new AbortController();
    void loadPortal(controller.signal);
    return () => controller.abort();
  }, [loadPortal]);

  const activePlacement: PartnerPortalPlacementWithSanitized | null =
    React.useMemo(() => {
      if (!portal) return null;
      return (
        portal.placements.find((p) => p.assetId === selectedAssetId) ??
        portal.placements[0] ??
        null
      );
    }, [portal, selectedAssetId]);

  const activeRateCard = React.useMemo(() => {
    if (!portal) return null;
    if (activePlacement) {
      return (
        portal.activeRateCards.find(
          (rc) => rc.product === activePlacement.product,
        ) ??
        portal.activeRateCards[0] ??
        null
      );
    }
    return portal.activeRateCards[0] ?? null;
  }, [portal, activePlacement]);

  const activeAssetId = activePlacement?.assetId ?? null;
  const activeVersionNumber = activePlacement?.currentVersionNumber ?? null;
  const resolvedEditorState = React.useMemo(
    () =>
      activePlacement
        ? resolveEditorCopy(activePlacement)
        : { copy: '', hadHiddenMarkup: false },
    [activePlacement],
  );
  const lastSyncedPlacementKeyRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (!activeAssetId || activeVersionNumber === null) return;
    const key = `${activeAssetId}:${activeVersionNumber}`;
    if (lastSyncedPlacementKeyRef.current === key) return;
    lastSyncedPlacementKeyRef.current = key;
    setDraftCopy(resolvedEditorState.copy);
    setHiddenMarkupStripped(resolvedEditorState.hadHiddenMarkup);
    setLiveAnalysis(null);
    setLiveAnalysisAssetId(null);
    lastAnalyzedAssetIdRef.current = null;
    setConfirmation((prev) =>
      prev && prev.assetId === activeAssetId ? prev : null,
    );
  }, [activeAssetId, activeVersionNumber, resolvedEditorState]);

  const activeProduct = activePlacement?.product ?? null;
  const activeTitle = activePlacement?.title ?? '';
  const partnerId = portal?.partner.id ?? null;

  // Run Pre-Flight immediately on placement load (0ms) and debounced (250ms) on edits
  React.useEffect(() => {
    if (!partnerId || !activeAssetId || !activeProduct || !draftCopy.trim()) {
      setLiveAnalysis(null);
      setLiveAnalysisAssetId(null);
      lastAnalyzedAssetIdRef.current = null;
      return;
    }

    const controller = new AbortController();
    const isInitialScan = lastAnalyzedAssetIdRef.current !== activeAssetId;
    const delayMs = isInitialScan ? 0 : 250;

    setAnalyzing(true);
    const timer = setTimeout(async () => {
      try {
        const isHtml =
          /<\/?(?:div|span|p|html|body|section|footer|table)\b/i.test(
            draftCopy,
          );
        const res = await fetch('/api/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            mode: 'preflight',
            product: activeProduct,
            channel: Channel.AFFILIATE_PAGE,
            contentFormat: isHtml
              ? ContentFormat.HTML
              : ContentFormat.PLAIN_TEXT,
            rawContent: draftCopy,
            title: activeTitle,
            affiliatePartnerId: partnerId,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as AnalyzeResultDTO;
          lastAnalyzedAssetIdRef.current = activeAssetId;
          setLiveAnalysis(data);
          setLiveAnalysisAssetId(activeAssetId);
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
      } finally {
        if (!controller.signal.aborted) {
          setAnalyzing(false);
        }
      }
    }, delayMs);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [partnerId, activeAssetId, activeProduct, activeTitle, draftCopy]);

  const handleInsertText = (
    exactQuote: string | null,
    replacementText: string,
  ) => {
    if (
      exactQuote &&
      draftCopy.toLowerCase().includes(exactQuote.toLowerCase())
    ) {
      const idx = draftCopy.toLowerCase().indexOf(exactQuote.toLowerCase());
      setDraftCopy(
        draftCopy.slice(0, idx) +
          replacementText +
          draftCopy.slice(idx + exactQuote.length),
      );
    } else if (
      !draftCopy
        .toLowerCase()
        .includes(replacementText.toLowerCase().slice(0, 32))
    ) {
      setDraftCopy((prev) =>
        prev.trim() ? `${prev.trim()}\n\n${replacementText}` : replacementText,
      );
    }
  };

  const handleApplyFix = (
    exactQuote: string | null,
    suggestedRewrite: string | null,
  ) => {
    if (!suggestedRewrite || !isDirectCopyReplacement(suggestedRewrite)) return;
    handleInsertText(exactQuote, suggestedRewrite);
  };

  const handleInsertDisclosure = (disclosureBody: string) => {
    if (!disclosureBody.trim()) return;
    handleInsertText(null, disclosureBody.trim());
  };

  const handleSubmitCorrectedCopy = async () => {
    if (!activePlacement || !draftCopy.trim()) return;
    setSubmitting(true);
    try {
      const res = await fetch(
        `/api/partner/${encodeURIComponent(token)}/submit`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            assetId: activePlacement.assetId,
            updatedCopy: draftCopy.trim(),
            submittedByEmail: submitterEmail.trim() || undefined,
            note: submitNote.trim() || undefined,
          }),
        },
      );

      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(
          body.error || `Submission failed (HTTP ${res.status})`,
        );
      }

      const data = (await res.json()) as {
        assetId?: string;
        assetCode?: string;
        versionNumber?: number;
        newVersionNumber?: number;
        contentSha256?: string;
        riskScore?: number;
        status?: string;
        findingsCount?: number;
        driftResolved?: boolean;
        submittedAt?: string;
      };

      const nextVersion =
        data.newVersionNumber ??
        data.versionNumber ??
        activePlacement.currentVersionNumber + 1;

      const resolvedFlag =
        typeof data.driftResolved === 'boolean'
          ? data.driftResolved
          : (data.findingsCount ?? 0) === 0;

      setConfirmation({
        assetId: data.assetId ?? activePlacement.assetId,
        assetCode: data.assetCode ?? activePlacement.assetCode,
        newVersionNumber: nextVersion,
        contentSha256: data.contentSha256,
        riskScore: data.riskScore ?? liveAnalysis?.riskScore,
        status: data.status,
        findingsCount: data.findingsCount,
        driftResolved: resolvedFlag,
        submittedAt: data.submittedAt ?? new Date().toISOString(),
      });

      toast.success(
        resolvedFlag
          ? 'Drift alert closed & copy submitted'
          : 'Corrected copy submitted',
        {
          description: resolvedFlag
            ? `Version v${nextVersion} closed the active drift alert and is queued for compliance verification.`
            : `Created version v${nextVersion} for ClearPath compliance verification.`,
        },
      );

      await loadPortal();
    } catch (err) {
      toast.error('Submission failed', {
        description:
          err instanceof Error ? err.message : 'Unable to submit corrected copy.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const hasFreshLiveAnalysis =
    liveAnalysis !== null && liveAnalysisAssetId === activeAssetId;

  const displayedFindings = React.useMemo(() => {
    const sourceFindings = hasFreshLiveAnalysis
      ? liveAnalysis.findings
      : (activePlacement?.openFindings ?? []);
    return [...sourceFindings].sort(
      (a, b) =>
        SEVERITY_RANK[b.severity as Severity] -
        SEVERITY_RANK[a.severity as Severity],
    );
  }, [hasFreshLiveAnalysis, liveAnalysis, activePlacement]);

  const checklistTone =
    analyzing || !hasFreshLiveAnalysis
      ? 'neutral'
      : displayedFindings.length === 0
        ? 'success'
        : displayedFindings.some((f) => f.severity === 'CRITICAL')
          ? 'danger'
          : 'warning';

  return (
    <div className="min-h-screen bg-surface text-ink flex flex-col">
      {/* Crisp 56px Standalone Top Bar */}
      <header className="h-14 border-b border-line bg-surface sticky top-0 z-20 px-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <svg
            width="20"
            height="20"
            viewBox="0 0 20 20"
            fill="none"
            aria-hidden="true"
            className="shrink-0"
          >
            <rect width="20" height="20" rx="5" className="fill-primary" />
            <path
              d="M6 13.5L13.5 6M13.5 6H8.5M13.5 6V11"
              className="stroke-surface"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span className="text-[14px] font-semibold tracking-[-0.015em] text-ink whitespace-nowrap">
            ClearPath Financial
          </span>
          <span className="text-ink-muted" aria-hidden="true">
            ·
          </span>
          <span className="text-[13px] text-ink-secondary truncate">
            Partner Correction Portal
          </span>
        </div>

        <div className="flex items-center gap-4 shrink-0">
          {portal && (
            <span className="text-[13px] font-medium text-ink hidden sm:inline">
              {portal.partner.name}
            </span>
          )}
          <Link
            href="/affiliates"
            className="inline-flex items-center gap-1 text-xs text-ink-tertiary hover:text-ink transition-colors duration-100"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to workspace
          </Link>
        </div>
      </header>

      {/* Single-Line Calm Live Rate Card Strip */}
      {portal && activeRateCard && (
        <div className="border-b border-line bg-canvas px-6 py-2.5">
          <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 flex-wrap tabular-nums">
              <span className="font-medium text-ink">
                Live rate card v{activeRateCard.version}
              </span>
              <span className="text-ink-muted" aria-hidden="true">
                ·
              </span>
              <span className="text-ink-secondary">
                {PRODUCT_LABELS[activeRateCard.product]}
              </span>
              <span className="text-ink-muted" aria-hidden="true">
                ·
              </span>
              <span className="font-medium text-ink">
                {formatRateStripSummary(activeRateCard)}
              </span>
            </div>
            <span className="text-ink-tertiary tabular-nums">
              Updated {formatRelativeTime(activeRateCard.updatedAt)}
            </span>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-6 py-8">
        {loading ? (
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-8">
            <div className="h-96 rounded-lg border border-line bg-canvas animate-pulse" />
            <div className="h-72 rounded-lg border border-line bg-canvas animate-pulse" />
          </div>
        ) : error || !portal ? (
          <div className="max-w-md mx-auto py-16 text-center space-y-3">
            <AlertTriangle
              className="h-6 w-6 text-danger mx-auto"
              aria-hidden="true"
            />
            <h1 className="text-[15px] font-semibold text-ink">
              Unable to open correction portal
            </h1>
            <p className="text-xs text-ink-secondary leading-relaxed">
              {error || 'This scoped partner link could not be verified.'}
            </p>
            <div className="pt-2">
              <Link
                href="/affiliates"
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-primary text-surface text-xs font-medium hover:bg-primary-hover transition-colors duration-100"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Return to Partners
              </Link>
            </div>
          </div>
        ) : portal.placements.length === 0 ? (
          <div className="max-w-md mx-auto py-16 text-center space-y-2">
            <CheckCircle2
              className="h-6 w-6 text-success mx-auto"
              aria-hidden="true"
            />
            <h1 className="text-[15px] font-semibold text-ink">
              All placements are compliant
            </h1>
            <p className="text-xs text-ink-secondary">
              No flagged placements currently require updates for{' '}
              {portal.partner.name}.
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Submission Confirmation Card */}
            {confirmation && (
              <div
                role="status"
                className="rounded-lg border border-success-border bg-success-bg px-4 py-4 flex flex-wrap items-start justify-between gap-4"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <CheckCircle2
                      className="h-4 w-4 text-success shrink-0"
                      aria-hidden="true"
                    />
                    <span className="text-[13.5px] font-semibold text-ink">
                      Submitted {confirmation.assetCode} v
                      {confirmation.newVersionNumber}
                    </span>
                    {confirmation.driftResolved && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-surface border border-success-border text-success-text">
                        Drift alert closed
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-ink-secondary leading-relaxed">
                    {confirmation.driftResolved
                      ? 'The open drift alert has been closed and your updated copy has been queued for ClearPath compliance verification.'
                      : (confirmation.findingsCount ?? 0) === 0
                        ? 'Your updated copy passed automated checks with zero blockers and has been queued for ClearPath compliance verification.'
                        : 'Your updated copy has been queued for ClearPath compliance verification. Resolve any remaining blockers below to close the active drift alert.'}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-ink-tertiary tabular-nums">
                    {confirmation.contentSha256 && (
                      <span>
                        SHA-256 receipt{' '}
                        <span className="font-mono text-ink">
                          {shortHash(confirmation.contentSha256, 12)}
                        </span>
                      </span>
                    )}
                    {typeof confirmation.riskScore === 'number' && (
                      <span>Risk score {confirmation.riskScore}/100</span>
                    )}
                    {confirmation.status && (
                      <span>
                        Status:{' '}
                        {confirmation.status === 'ESCALATED_LEGAL'
                          ? 'Queued for Legal verification'
                          : 'Queued for Compliance verification'}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <Link
                    href={`/assets/${encodeURIComponent(confirmation.assetId)}`}
                    className="h-8 px-3 rounded-md border border-line bg-surface hover:bg-surface-hover text-xs font-medium text-ink inline-flex items-center gap-1 transition-colors duration-100"
                  >
                    View in ClearPath
                    <ArrowUpRight className="h-3.5 w-3.5 text-ink-tertiary" />
                  </Link>
                  <Link
                    href="/affiliates"
                    className="h-8 px-2.5 rounded-md text-xs font-medium text-ink-secondary hover:text-ink hover:bg-surface inline-flex items-center gap-1 transition-colors duration-100"
                  >
                    Affiliates
                  </Link>
                </div>
              </div>
            )}

            {/* Placement Switcher (only when >1 placement exists) */}
            {portal.placements.length > 1 && (
              <div className="flex flex-wrap items-center gap-2 border-b border-line pb-4">
                {portal.placements.map((p) => {
                  const active = activePlacement?.assetId === p.assetId;
                  return (
                    <button
                      key={p.assetId}
                      type="button"
                      onClick={() => setSelectedAssetId(p.assetId)}
                      className={cn(
                        'px-3 py-1.5 rounded-md border text-xs font-medium transition-colors duration-100 cursor-pointer inline-flex items-center gap-2',
                        active
                          ? 'bg-surface-active border-line-strong text-ink'
                          : 'bg-surface border-line text-ink-secondary hover:bg-canvas',
                      )}
                    >
                      <StatusDot tone={getAssetStatusDotTone(p.status)} />
                      <span>{p.title}</span>
                      <span className="text-ink-tertiary tabular-nums">
                        {p.assetCode}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Clean 2-Column Layout: 1fr Editor + 320px Pre-Flight Checklist */}
            {activePlacement && (
              <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-8 items-start">
                {/* Left Column: Flagged Copy Summary + Editor + Disclosures */}
                <div className="min-w-0 space-y-6">
                  {/* Placement Heading */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                      <h1 className="text-[18px] font-semibold tracking-[-0.015em] text-ink">
                        {activePlacement.title}
                      </h1>
                      <StatusDot
                        tone={getAssetStatusDotTone(activePlacement.status)}
                        label={ASSET_STATUS_LABELS[activePlacement.status]}
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-ink-tertiary tabular-nums">
                      <span>
                        {activePlacement.assetCode} · v
                        {activePlacement.currentVersionNumber}
                      </span>
                      {activePlacement.monitoredUrl && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-[11.5px]">
                            {formatDisplayPartnerUrl(
                              activePlacement.monitoredUrl,
                            )}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Flagged Drift & Quarantined Hidden DOM Notes */}
                  {activePlacement.openDrifts.length > 0 && (
                    <div className="space-y-3">
                      {activePlacement.openDrifts.map((drift) => (
                        <div
                          key={drift.id}
                          className={cn(
                            'rounded-lg border p-4 space-y-2.5',
                            drift.cloakingPayload
                              ? 'border-danger-border bg-danger-bg'
                              : 'border-warning-border bg-warning-bg',
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={cn(
                                'text-xs font-semibold',
                                drift.cloakingPayload
                                  ? 'text-danger-text'
                                  : 'text-warning-text',
                              )}
                            >
                              {DRIFT_TYPE_LABELS[drift.driftType]}
                            </span>
                            <span className="text-[11px] text-ink-tertiary tabular-nums">
                              Detected {formatRelativeTime(drift.detectedAt)}
                            </span>
                          </div>
                          <p className="text-xs text-ink-secondary leading-relaxed">
                            {sanitizeDisplayUrls(drift.summary)}
                          </p>
                          {drift.cloakingPayload && (
                            <div className="space-y-1">
                              <div className="text-[11px] font-medium text-danger-text">
                                Quarantined hidden markup (must be removed)
                              </div>
                              <pre className="p-2.5 rounded-md border border-danger-border bg-surface font-mono text-[11px] text-ink whitespace-pre-wrap break-all overflow-x-auto">
                                <code>{drift.cloakingPayload}</code>
                              </pre>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Corrected Copy Editor */}
                  <div className="space-y-4">
                    {hiddenMarkupStripped && (
                      <div className="rounded-md border border-line bg-canvas px-3 py-2 text-xs text-ink-secondary flex items-start gap-2 leading-relaxed">
                        <Info
                          className="h-3.5 w-3.5 text-ink-tertiary shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <span>
                          Hidden HTML markup and concealed comments were
                          stripped automatically; edit the consumer-visible
                          disclosure copy below.
                        </span>
                      </div>
                    )}

                    <div>
                      <FieldLabel htmlFor="partner-copy-editor" required>
                        Corrected placement copy
                      </FieldLabel>
                      <Textarea
                        id="partner-copy-editor"
                        value={draftCopy}
                        onChange={(e) => setDraftCopy(e.target.value)}
                        rows={11}
                        className="min-h-[240px] text-[13.5px] leading-relaxed"
                        placeholder="Edit your placement copy until all pre-flight items pass..."
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <FieldLabel htmlFor="partner-email">
                          Contact email (optional)
                        </FieldLabel>
                        <Input
                          id="partner-email"
                          type="email"
                          value={submitterEmail}
                          onChange={(e) => setSubmitterEmail(e.target.value)}
                          placeholder={`editorial@${portal.partner.domain}`}
                        />
                      </div>
                      <div>
                        <FieldLabel htmlFor="partner-note">
                          Summary of changes (optional)
                        </FieldLabel>
                        <Input
                          id="partner-note"
                          value={submitNote}
                          onChange={(e) => setSubmitNote(e.target.value)}
                          placeholder="Updated APR to match live rate card"
                        />
                      </div>
                    </div>
                  </div>

                  {/* 1-Click Live-Rate-Synced Required Disclosures */}
                  {activePlacement.requiredDisclosures.length > 0 && (
                    <section className="space-y-2.5 pt-2 border-t border-line">
                      <div>
                        <h2 className="text-[13.5px] font-semibold text-ink">
                          Required ClearPath disclosures
                        </h2>
                        <p className="text-xs text-ink-tertiary mt-0.5">
                          Automatically synchronized with ClearPath&apos;s live
                          rate card. Click to insert verbatim into your draft.
                        </p>
                      </div>

                      <div className="divide-y divide-line border border-line rounded-lg bg-surface overflow-hidden">
                        {activePlacement.requiredDisclosures.map((disc) => (
                          <div
                            key={disc.id}
                            className="p-3.5 flex items-start justify-between gap-3"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="text-xs font-medium text-ink">
                                {disc.title}
                              </div>
                              <p className="text-xs text-ink-secondary leading-relaxed">
                                {disc.body}
                              </p>
                            </div>
                            <Button
                              variant="outline"
                              size="xs"
                              onClick={() => handleInsertDisclosure(disc.body)}
                              className="shrink-0"
                            >
                              <Plus className="h-3 w-3" />
                              Insert
                            </Button>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}
                </div>

                {/* Right Column (320px): Live Pre-Flight Checklist + Submit Action */}
                <aside className="lg:sticky lg:top-20 space-y-4">
                  <div className="rounded-lg border border-line bg-surface overflow-hidden">
                    <div className="px-4 py-3 border-b border-line bg-canvas flex items-center justify-between gap-2">
                      <span className="text-[13px] font-semibold text-ink">
                        Pre-flight checklist
                      </span>
                      <StatusDot
                        tone={checklistTone}
                        emphasis="semantic"
                        label={
                          analyzing || !hasFreshLiveAnalysis
                            ? 'Checking...'
                            : displayedFindings.length === 0
                              ? 'Ready'
                              : `${displayedFindings.length} issue${displayedFindings.length === 1 ? '' : 's'}`
                        }
                      />
                    </div>

                    {displayedFindings.length === 0 ? (
                      <div className="p-4 text-xs text-ink-secondary leading-relaxed">
                        {analyzing || !hasFreshLiveAnalysis
                          ? 'Validating your draft against ClearPath live rates and statutory disclosures...'
                          : 'Zero compliance blockers detected. Your corrected copy matches ClearPath’s active rate card.'}
                      </div>
                    ) : (
                      <div className="divide-y divide-line-subtle max-h-[440px] overflow-y-auto">
                        {displayedFindings.map((finding, idx) => (
                          <div
                            key={`${finding.ruleId}-${idx}`}
                            className="p-3.5 space-y-2"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <StatusDot
                                tone={getSeverityDotTone(finding.severity)}
                                label={
                                  <span className="text-xs font-medium text-ink whitespace-normal">
                                    {finding.title}
                                  </span>
                                }
                                className="items-start"
                                dotClassName="mt-1.5"
                              />
                            </div>

                            <div className="text-[11px] text-ink-tertiary">
                              {finding.statutoryCitation}
                            </div>

                            <p className="text-xs text-ink-secondary leading-relaxed">
                              {finding.explanation}
                            </p>

                            {finding.suggestedRewrite &&
                              (isDirectCopyReplacement(
                                finding.suggestedRewrite,
                              ) ? (
                                <Button
                                  variant="outline"
                                  size="xs"
                                  onClick={() =>
                                    handleApplyFix(
                                      finding.exactQuote,
                                      finding.suggestedRewrite,
                                    )
                                  }
                                >
                                  Apply suggested fix
                                </Button>
                              ) : (
                                <div className="rounded-md border border-line bg-canvas px-2.5 py-2 text-[11.5px] text-ink-secondary leading-relaxed">
                                  <span className="font-medium text-ink">
                                    Guidance:{' '}
                                  </span>
                                  {finding.suggestedRewrite}
                                </div>
                              ))}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <Button
                    variant="primary"
                    size="lg"
                    loading={submitting}
                    disabled={!draftCopy.trim()}
                    onClick={() => void handleSubmitCorrectedCopy()}
                    className="w-full"
                  >
                    Submit Corrected Copy
                  </Button>

                  <p className="text-[11.5px] text-ink-tertiary leading-relaxed text-center">
                    Creates a new immutable version linked directly to{' '}
                    <span className="tabular-nums text-ink-secondary">
                      {activePlacement.assetCode}
                    </span>{' '}
                    for compliance re-verification.
                  </p>
                </aside>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
