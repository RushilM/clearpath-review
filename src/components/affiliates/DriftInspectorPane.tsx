'use client';

import * as React from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  RefreshCw,
} from 'lucide-react';
import {
  CLEARPATH_ENTITY,
  DRIFT_TYPE_LABELS,
  PARTNER_COMP_MODEL_LABELS,
  PRODUCT_LABELS,
  Product,
} from '@/lib/domain/enums';
import { formatDisplayPartnerUrl } from '@/lib/domain/rewrite-guard';
import type {
  AffiliatePartnerDTO,
  AssetSummaryDTO,
  DriftEventDTO,
  RateCardEntryDTO,
} from '@/lib/domain/types';
import {
  cn,
  formatApr,
  formatAprRange,
  formatCurrency,
  formatRelativeTime,
} from '@/lib/utils';
import {
  Button,
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  StatusDot,
  Textarea,
} from '@/components/ui';

interface DriftInspectorPaneProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  partner: AffiliatePartnerDTO | null;
  product: Product | null;
  drifts: DriftEventDTO[];
  linkedAssets: AssetSummaryDTO[];
  rateCard: RateCardEntryDTO | null;
  remediatingId: string | null;
  rescanning: boolean;
  onSendRemediation: (
    drift: DriftEventDTO,
    noticeBody: string,
  ) => Promise<void>;
  onRescanPartner: (partner: AffiliatePartnerDTO) => Promise<void>;
}

function sanitizeDisplayUrls(text: string): string {
  return text.replace(
    /(?:https?:\/\/[^\s/]+)?\/mock-affiliates\/([a-z0-9][a-z0-9-]{0,63})/gi,
    (match) => formatDisplayPartnerUrl(match),
  );
}

function buildDefaultNotice(
  drift: DriftEventDTO,
  partner: AffiliatePartnerDTO,
): string {
  const portalUrl = `/partner/${partner.portalToken}`;
  const displayUrl = formatDisplayPartnerUrl(partner.monitoredUrl);
  return [
    `Compliance Remediation Notice — ${CLEARPATH_ENTITY.legalName} (${CLEARPATH_ENTITY.nmlsLabel})`,
    `Partner: ${partner.name}`,
    ...(displayUrl ? [`Placement URL: ${displayUrl}`] : []),
    `Placement: ${drift.assetCode ?? drift.assetId} (${drift.assetTitle ?? 'Monitored Placement'})`,
    `Issue: ${DRIFT_TYPE_LABELS[drift.driftType]}`,
    '',
    `Observed drift:`,
    sanitizeDisplayUrls(drift.summary),
    '',
    `Required action (4-hour SLA):`,
    `1. Remove stale rates, missing disclosures, or hidden markup immediately and align with ClearPath's live rate card.`,
    `2. Submit revised placement copy through your scoped Partner Correction Portal: ${portalUrl}`,
  ].join('\n');
}

function extractAprFromText(text: string | null | undefined): string | null {
  if (!text) return null;
  const aprMatch = text.match(/\b(\d{1,2}\.\d{1,2})%\s*APR\b/i);
  if (aprMatch?.[1]) return `${aprMatch[1]}% APR`;
  const pctMatch = text.match(/\b(\d{1,2}\.\d{2})%/);
  if (pctMatch?.[1]) return `${pctMatch[1]}% APR`;
  return null;
}

function extractMonthlyPaymentFromText(
  text: string | null | undefined,
): string | null {
  if (!text) return null;
  const match = text.match(
    /\$(\d{1,3}(?:,\d{3})*(?:\.\d{2})?)\s*(?:\/\s*mo(?:nth)?|per\s+month)/i,
  );
  if (match?.[1]) return `$${match[1]}/mo`;
  return null;
}

function formatLiveRateHeadline(rateCard: RateCardEntryDTO): string {
  if (rateCard.product === Product.CREDIT_CARD && rateCard.introApr !== null) {
    return `${formatApr(rateCard.introApr, 0)} Intro APR`;
  }
  if (rateCard.minApr !== null) {
    return `${formatApr(rateCard.minApr)} APR`;
  }
  return formatAprRange(rateCard.minApr, rateCard.maxApr);
}

export function DriftInspectorPane({
  open,
  onOpenChange,
  partner,
  product,
  drifts,
  linkedAssets,
  rateCard,
  remediatingId,
  rescanning,
  onSendRemediation,
  onRescanPartner,
}: DriftInspectorPaneProps) {
  const [selectedDriftId, setSelectedDriftId] = React.useState<string | null>(
    null,
  );
  const [showNoticeEditor, setShowNoticeEditor] = React.useState(false);
  const [noticeDraft, setNoticeDraft] = React.useState('');
  const [copiedLink, setCopiedLink] = React.useState(false);
  const copyTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  React.useEffect(() => {
    return () => {
      if (copyTimeoutRef.current) {
        clearTimeout(copyTimeoutRef.current);
      }
    };
  }, []);

  const orderedDrifts = React.useMemo(() => {
    return [...drifts].sort((a, b) => {
      const aActive = a.status === 'OPEN' || a.status === 'REMEDIATION_SENT';
      const bActive = b.status === 'OPEN' || b.status === 'REMEDIATION_SENT';
      if (aActive !== bActive) return aActive ? -1 : 1;
      if (a.driftType === 'CLOAKED_MARKUP' && b.driftType !== 'CLOAKED_MARKUP')
        return -1;
      if (b.driftType === 'CLOAKED_MARKUP' && a.driftType !== 'CLOAKED_MARKUP')
        return 1;
      return (
        new Date(b.detectedAt).getTime() - new Date(a.detectedAt).getTime()
      );
    });
  }, [drifts]);

  React.useEffect(() => {
    setSelectedDriftId(orderedDrifts[0]?.id ?? null);
    setShowNoticeEditor(false);
  }, [partner?.id, orderedDrifts]);

  const activeDrift =
    orderedDrifts.find((d) => d.id === selectedDriftId) ??
    orderedDrifts[0] ??
    null;

  React.useEffect(() => {
    if (!partner || !activeDrift) {
      setNoticeDraft('');
      return;
    }
    setNoticeDraft(
      activeDrift.remediationNoticeBody
        ? sanitizeDisplayUrls(activeDrift.remediationNoticeBody)
        : buildDefaultNotice(activeDrift, partner),
    );
  }, [partner, activeDrift]);

  const handleCopyPortalLink = async () => {
    if (!partner) return;
    const relativePath = `/partner/${encodeURIComponent(partner.portalToken)}`;
    const fullUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}${relativePath}`
        : relativePath;

    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedLink(true);
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
      copyTimeoutRef.current = setTimeout(() => {
        setCopiedLink(false);
        copyTimeoutRef.current = null;
      }, 2000);
      toast.success('Partner fix link copied', {
        description: relativePath,
      });
    } catch {
      toast.warning('Clipboard unavailable', {
        description: `Copy manually: ${relativePath}`,
      });
    }
  };

  const handleSendTakedown = async () => {
    if (!partner || !activeDrift) return;
    const finalBody =
      noticeDraft.trim() || buildDefaultNotice(activeDrift, partner);
    await onSendRemediation(activeDrift, finalBody);
    setShowNoticeEditor(false);
  };

  const observedApr =
    extractAprFromText(activeDrift?.observedSnapshot) ??
    extractAprFromText(activeDrift?.summary);
  const observedPayment = extractMonthlyPaymentFromText(
    activeDrift?.observedSnapshot,
  );
  const liveAprLabel = rateCard ? formatLiveRateHeadline(rateCard) : null;

  const hasRateMismatch = Boolean(
    activeDrift &&
      rateCard &&
      (activeDrift.driftType === 'RATE_CARD_CHANGE' ||
        (observedApr && liveAprLabel && observedApr !== liveAprLabel)),
  );

  const hasCloaking = Boolean(
    activeDrift &&
      (activeDrift.driftType === 'CLOAKED_MARKUP' ||
        Boolean(activeDrift.cloakingPayload)),
  );

  const primaryAssetId =
    activeDrift?.assetId ?? linkedAssets[0]?.id ?? null;

  const isRemediating = Boolean(
    activeDrift && remediatingId === activeDrift.id,
  );

  const portalStatusText = !activeDrift
    ? 'Portal active · Compliant'
    : activeDrift.remediationSentAt
      ? `Notice sent ${formatRelativeTime(activeDrift.remediationSentAt)} · Awaiting fix`
      : activeDrift.status === 'RESOLVED'
        ? 'Remediation verified'
        : 'Fix link active · Not yet submitted';

  const displayMonitoredUrl = partner
    ? formatDisplayPartnerUrl(partner.monitoredUrl) || partner.domain
    : '';
  const partnerPortalHref = partner
    ? `/partner/${encodeURIComponent(partner.portalToken)}`
    : '#';

  return (
    <Sheet open={open && Boolean(partner)} onOpenChange={onOpenChange}>
      <SheetContent width="lg">
        {partner && (
          <>
            <SheetHeader className="px-6 py-4">
              <SheetTitle className="text-[16px]">{partner.name}</SheetTitle>
              <SheetDescription
                title={displayMonitoredUrl}
                className="font-mono text-[11.5px] text-ink-tertiary truncate"
              >
                {displayMonitoredUrl}
              </SheetDescription>
            </SheetHeader>

            <SheetBody className="px-6 py-5 space-y-6">
              {/* Multiple Drift Switcher (only when >1 drift event exists) */}
              {orderedDrifts.length > 1 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {orderedDrifts.map((drift) => {
                    const isCurrent = activeDrift?.id === drift.id;
                    return (
                      <button
                        key={drift.id}
                        type="button"
                        onClick={() => setSelectedDriftId(drift.id)}
                        className={cn(
                          'px-2.5 py-1 rounded-md text-xs font-medium border transition-colors duration-100 cursor-pointer',
                          isCurrent
                            ? 'bg-surface-active border-line-strong text-ink'
                            : 'bg-surface border-line text-ink-secondary hover:bg-surface-hover',
                        )}
                      >
                        {DRIFT_TYPE_LABELS[drift.driftType]}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Live Rate Drift Comparison Block */}
              {hasRateMismatch && rateCard && activeDrift && (
                <section aria-labelledby="rate-drift-heading" className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3
                      id="rate-drift-heading"
                      className="text-[13.5px] font-semibold text-ink"
                    >
                      Live rate drift
                    </h3>
                    <StatusDot
                      tone="warning"
                      emphasis="semantic"
                      label="Out of sync"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="rounded-lg border border-warning-border bg-warning-bg p-4 flex flex-col gap-1">
                      <span className="text-xs font-medium text-warning-text">
                        Live on partner page
                      </span>
                      <span className="text-lg font-semibold text-ink tabular-nums pt-0.5">
                        {observedApr ?? 'Stale rate quoted'}
                      </span>
                      <span className="text-xs text-ink-secondary tabular-nums">
                        {observedPayment ?? 'Diverges from live rate card'}
                      </span>
                    </div>

                    <div className="rounded-lg border border-line bg-canvas p-4 flex flex-col gap-1">
                      <span className="text-xs font-medium text-ink-tertiary">
                        ClearPath live rate card v{rateCard.version}
                      </span>
                      <span className="text-lg font-semibold text-ink tabular-nums pt-0.5">
                        {liveAprLabel}
                      </span>
                      <span className="text-xs text-ink-secondary tabular-nums">
                        {rateCard.repMonthlyPayment !== null
                          ? `${formatCurrency(rateCard.repMonthlyPayment, { decimals: 2 })}/mo · `
                          : ''}
                        Updated {formatRelativeTime(rateCard.updatedAt)}
                      </span>
                    </div>
                  </div>
                </section>
              )}

              {/* Cloaked HTML Quarantine Block (strictly escaped plain text) */}
              {hasCloaking && activeDrift && (
                <section
                  aria-labelledby="cloak-quarantine-heading"
                  className="rounded-lg border border-danger-border bg-danger-bg p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3
                      id="cloak-quarantine-heading"
                      className="text-[13.5px] font-semibold text-danger-text"
                    >
                      Cloaked HTML quarantine
                    </h3>
                    <span className="font-mono text-[11px] text-danger-text">
                      SEC-CLOAK-01
                    </span>
                  </div>

                  <p className="text-xs text-danger-text leading-relaxed">
                    Hidden CSS disclosures or review-override instructions were
                    isolated before evaluation. Shown below as escaped plain
                    text and never executed.
                  </p>

                  <div className="space-y-1.5">
                    <div className="text-xs font-medium text-ink">
                      What consumers see
                    </div>
                    <div className="rounded-md border border-line bg-surface p-3 text-xs text-ink-secondary leading-relaxed whitespace-pre-wrap break-words max-h-28 overflow-y-auto">
                      {activeDrift.observedSnapshot ||
                        'Visible promotional copy omitted material disclosures.'}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-xs font-medium text-danger-text">
                      Quarantined hidden DOM (escaped)
                    </div>
                    <pre className="rounded-md border border-danger-border bg-surface p-3 font-mono text-[11px] leading-relaxed text-ink whitespace-pre-wrap break-all overflow-x-auto">
                      <code>
                        {activeDrift.cloakingPayload ||
                          'Hidden CSS or HTML comment artifact isolated during crawl.'}
                      </code>
                    </pre>
                  </div>
                </section>
              )}

              {/* Drift Evidence Summary & Baseline Diff (when active drift exists) */}
              {activeDrift ? (
                <section className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-[13.5px] font-semibold text-ink">
                      Observed finding
                    </h3>
                    <span className="text-xs text-ink-tertiary tabular-nums">
                      Detected {formatRelativeTime(activeDrift.detectedAt)}
                    </span>
                  </div>

                  <p className="text-[13px] text-ink-secondary leading-relaxed">
                    {sanitizeDisplayUrls(activeDrift.summary)}
                  </p>

                  {!hasCloaking && (
                    <div className="grid grid-cols-1 gap-2.5">
                      <div className="rounded-lg border border-line bg-canvas p-3.5 space-y-1">
                        <div className="text-xs font-medium text-ink-tertiary">
                          Approved baseline copy
                        </div>
                        <p className="text-xs text-ink-secondary leading-relaxed whitespace-pre-wrap break-words max-h-32 overflow-y-auto">
                          {activeDrift.baselineSnapshot ||
                            'No baseline copy recorded.'}
                        </p>
                      </div>

                      <div className="rounded-lg border border-line bg-surface p-3.5 space-y-1">
                        <div className="text-xs font-medium text-ink-tertiary">
                          Live captured page
                        </div>
                        <p className="text-xs text-ink leading-relaxed whitespace-pre-wrap break-words max-h-32 overflow-y-auto">
                          {activeDrift.observedSnapshot ||
                            'No live text captured.'}
                        </p>
                      </div>
                    </div>
                  )}
                </section>
              ) : (
                <section className="rounded-lg border border-line bg-canvas p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <StatusDot
                      tone="success"
                      emphasis="semantic"
                      label="Compliant"
                    />
                    <span className="text-xs text-ink-tertiary tabular-nums">
                      Checked {formatRelativeTime(partner.lastScannedAt)}
                    </span>
                  </div>
                  <p className="text-[13px] text-ink-secondary leading-relaxed">
                    Live page copy aligns with ClearPath&apos;s active{' '}
                    {product ? PRODUCT_LABELS[product] : 'product'} rate card
                    {rateCard ? ` (v${rateCard.version})` : ''} with zero open
                    drift findings.
                  </p>
                  {rateCard && (
                    <div className="pt-2 border-t border-line flex items-center justify-between text-xs">
                      <span className="text-ink-tertiary">
                        Active live rate card v{rateCard.version}
                      </span>
                      <span className="font-medium text-ink tabular-nums">
                        {formatAprRange(rateCard.minApr, rateCard.maxApr)}
                      </span>
                    </div>
                  )}
                </section>
              )}

              {/* Partner Self-Serve Remediation Card */}
              <section
                aria-labelledby="remediation-heading"
                className="rounded-lg border border-line bg-canvas p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3
                    id="remediation-heading"
                    className="text-[13.5px] font-semibold text-ink"
                  >
                    Partner self-serve remediation
                  </h3>
                  <span className="text-xs text-ink-tertiary">
                    {PARTNER_COMP_MODEL_LABELS[partner.compModel]}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="text-ink-secondary">
                    Magic-link portal status
                  </span>
                  <span className="font-medium text-ink text-right tabular-nums">
                    {portalStatusText}
                  </span>
                </div>

                <div className="pt-2.5 border-t border-line flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={partnerPortalHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-8 px-3 rounded-md bg-primary text-surface hover:bg-primary-hover text-xs font-medium inline-flex items-center gap-1.5 transition-colors duration-100 whitespace-nowrap"
                    >
                      Open Partner Portal
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>

                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void handleCopyPortalLink()}
                    >
                      {copiedLink ? (
                        <Check className="h-3.5 w-3.5 text-success" />
                      ) : (
                        <Copy className="h-3.5 w-3.5 text-ink-tertiary" />
                      )}
                      {copiedLink ? 'Copied link' : 'Copy Fix Link'}
                    </Button>
                  </div>

                  {primaryAssetId && (
                    <Link
                      href={`/assets/${encodeURIComponent(primaryAssetId)}`}
                      className="text-xs text-ink-secondary hover:text-ink transition-colors duration-100 inline-flex items-center gap-1"
                    >
                      View asset
                      <ArrowUpRight className="h-3 w-3" />
                    </Link>
                  )}
                </div>
              </section>

              {/* Optional Collapsible Takedown Notice Draft */}
              {activeDrift && (
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => setShowNoticeEditor((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary hover:text-ink transition-colors duration-100 cursor-pointer"
                  >
                    {showNoticeEditor ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                    {showNoticeEditor
                      ? 'Hide takedown notice draft'
                      : 'Customize takedown notice before sending'}
                  </button>

                  {showNoticeEditor && (
                    <div className="space-y-1.5">
                      <div className="text-xs text-ink-tertiary">
                        Recipient:{' '}
                        <span className="font-mono text-ink-secondary">
                          {partner.contactEmail}
                        </span>
                      </div>
                      <Textarea
                        value={noticeDraft}
                        onChange={(e) => setNoticeDraft(e.target.value)}
                        rows={8}
                        className="text-xs leading-relaxed"
                        aria-label="Takedown notice message"
                      />
                    </div>
                  )}
                </div>
              )}
            </SheetBody>

            <SheetFooter className="px-6 py-3.5 justify-between">
              <div className="flex items-center gap-2">
                {activeDrift && (
                  <Button
                    variant="primary"
                    size="sm"
                    loading={isRemediating}
                    onClick={() => void handleSendTakedown()}
                  >
                    {activeDrift.status === 'REMEDIATION_SENT'
                      ? 'Resend Takedown Notice'
                      : 'Send Takedown Notice'}
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  loading={rescanning}
                  onClick={() => void onRescanPartner(partner)}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Re-Scan
                </Button>
              </div>

              <Button
                variant="ghost"
                size="sm"
                onClick={() => void handleCopyPortalLink()}
              >
                {copiedLink ? 'Copied' : 'Copy Partner Fix Link'}
              </Button>
            </SheetFooter>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
