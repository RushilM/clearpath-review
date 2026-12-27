'use client';

import * as React from 'react';
import { toast } from 'sonner';
import { AlertTriangle, ArrowRight, RefreshCw } from 'lucide-react';
import { CHANNEL_LABELS, Product } from '@/lib/domain/enums';
import type {
  RateCardCascadePreview,
  RateCardCascadeResult,
  RateCardEntryDTO,
} from '@/lib/domain/types';
import {
  computeAmortizedMonthlyPayment,
  interpolateDisclosureBody,
} from '@/lib/policy/interpolate-disclosure';
import { formatApr, formatCurrency } from '@/lib/utils';
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FieldLabel,
  Input,
  StatusDot,
  Textarea,
} from '@/components/ui';
import { useWorkspace } from '@/components/shell';

interface BlastRadiusModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  rateCard: RateCardEntryDTO | null;
  onPublished: (result: RateCardCascadeResult) => void;
}

function parseNullableNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

function formatFieldLabel(field: string): string {
  switch (field) {
    case 'minApr':
      return 'Min APR';
    case 'maxApr':
      return 'Max APR';
    case 'baseRate':
      return 'Base rate';
    case 'introApr':
      return 'Intro APR';
    case 'introMonths':
      return 'Intro term';
    case 'originationFeeMinPct':
      return 'Orig. fee min';
    case 'originationFeeMaxPct':
      return 'Orig. fee max';
    case 'annualFee':
      return 'Annual fee';
    case 'repMonthlyPayment':
      return 'Rep. payment';
    case 'promoExpiresAt':
      return 'Promo expiry';
    default:
      return field;
  }
}

function formatRateCardDeltaValue(
  field: string,
  value: string | number | null,
): string {
  if (value === null || value === undefined) return '—';
  if (typeof value !== 'number') return String(value);
  const key = field.toLowerCase();
  if (key.includes('monthlypayment')) {
    return `${formatCurrency(value, { decimals: 2 })}/mo`;
  }
  if (key.includes('loanamount')) {
    return formatCurrency(value, { decimals: 0 });
  }
  if (
    key.includes('annualfee') ||
    key.includes('usd') ||
    (key.includes('fee') && !key.includes('pct'))
  ) {
    return formatCurrency(value);
  }
  if (key.includes('months') || key.includes('term')) {
    return `${value} mo`;
  }
  return formatApr(value);
}

export function BlastRadiusModal({
  open,
  onOpenChange,
  rateCard,
  onPublished,
}: BlastRadiusModalProps) {
  const {
    actorName,
    actorRole,
    refreshWorkspaceCounts,
    bumpWorkspaceRevision,
  } = useWorkspace();

  const [minApr, setMinApr] = React.useState('');
  const [maxApr, setMaxApr] = React.useState('');
  const [baseRate, setBaseRate] = React.useState('');
  const [introApr, setIntroApr] = React.useState('');
  const [introMonths, setIntroMonths] = React.useState('');
  const [origMin, setOrigMin] = React.useState('');
  const [origMax, setOrigMax] = React.useState('');
  const [annualFee, setAnnualFee] = React.useState('');
  const [promoExpiresAt, setPromoExpiresAt] = React.useState('');
  const [repExampleText, setRepExampleText] = React.useState('');
  const [repExampleManuallyEdited, setRepExampleManuallyEdited] =
    React.useState(false);

  const [preview, setPreview] = React.useState<RateCardCascadePreview | null>(
    null,
  );
  const [previewing, setPreviewing] = React.useState(false);
  const [publishing, setPublishing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open || !rateCard) return;
    setMinApr(rateCard.minApr !== null ? String(rateCard.minApr) : '');
    setMaxApr(rateCard.maxApr !== null ? String(rateCard.maxApr) : '');
    setBaseRate(rateCard.baseRate !== null ? String(rateCard.baseRate) : '');
    setIntroApr(rateCard.introApr !== null ? String(rateCard.introApr) : '');
    setIntroMonths(
      rateCard.introMonths !== null ? String(rateCard.introMonths) : '',
    );
    setOrigMin(
      rateCard.originationFeeMinPct !== null
        ? String(rateCard.originationFeeMinPct)
        : '',
    );
    setOrigMax(
      rateCard.originationFeeMaxPct !== null
        ? String(rateCard.originationFeeMaxPct)
        : '',
    );
    setAnnualFee(rateCard.annualFee !== null ? String(rateCard.annualFee) : '');
    setPromoExpiresAt(
      rateCard.promoExpiresAt ? rateCard.promoExpiresAt.slice(0, 10) : '',
    );
    setRepExampleText(rateCard.repExampleText || '');
    setRepExampleManuallyEdited(false);
    setPreview(null);
    setError(null);
  }, [open, rateCard]);

  // Live amortized monthly payment & representative example preview as rates change
  const liveRepSync = React.useMemo(() => {
    if (!rateCard) {
      return {
        nextPayment: null as number | null,
        paymentChanged: false,
        syncedExample: '',
      };
    }

    const nextMinApr = parseNullableNumber(minApr);
    const nextMaxApr = parseNullableNumber(maxApr);
    const nextBaseRate = parseNullableNumber(baseRate);
    const nextIntroApr = parseNullableNumber(introApr);
    const nextIntroMonths = parseNullableNumber(introMonths);
    const nextOrigMin = parseNullableNumber(origMin);
    const nextOrigMax = parseNullableNumber(origMax);
    const nextAnnualFee = parseNullableNumber(annualFee);

    const effectiveRate =
      rateCard.product === Product.MORTGAGE_PREQUAL
        ? (nextBaseRate ?? nextMinApr)
        : nextMinApr;

    const computedPayment =
      effectiveRate !== null &&
      rateCard.repLoanAmount != null &&
      rateCard.repTermMonths != null
        ? computeAmortizedMonthlyPayment(
            rateCard.repLoanAmount,
            effectiveRate,
            rateCard.repTermMonths,
          )
        : rateCard.repMonthlyPayment;

    const paymentChanged =
      computedPayment !== null &&
      rateCard.repMonthlyPayment !== null &&
      Math.abs(computedPayment - rateCard.repMonthlyPayment) >= 0.01;

    const syncedExample = interpolateDisclosureBody(
      {
        product: rateCard.product,
        body: rateCard.repExampleText || '',
      },
      {
        product: rateCard.product,
        minApr: nextMinApr,
        maxApr: nextMaxApr,
        baseRate: nextBaseRate,
        introApr: nextIntroApr,
        introMonths: nextIntroMonths,
        originationFeeMinPct: nextOrigMin,
        originationFeeMaxPct: nextOrigMax,
        annualFee: nextAnnualFee,
        repLoanAmount: rateCard.repLoanAmount,
        repTermMonths: rateCard.repTermMonths,
        repMonthlyPayment: computedPayment,
      },
    );

    return {
      nextPayment: computedPayment,
      paymentChanged,
      syncedExample,
    };
  }, [
    rateCard,
    minApr,
    maxApr,
    baseRate,
    introApr,
    introMonths,
    origMin,
    origMax,
    annualFee,
  ]);

  React.useEffect(() => {
    if (!open || !rateCard || repExampleManuallyEdited) return;
    if (liveRepSync.syncedExample) {
      setRepExampleText(liveRepSync.syncedExample);
    }
  }, [open, rateCard, repExampleManuallyEdited, liveRepSync.syncedExample]);

  const buildPatch = React.useCallback(() => {
    if (!rateCard) return {};
    const patch: Record<string, unknown> = {};

    const nextMinApr = parseNullableNumber(minApr);
    const nextMaxApr = parseNullableNumber(maxApr);
    const nextBaseRate = parseNullableNumber(baseRate);
    const nextIntroApr = parseNullableNumber(introApr);
    const nextIntroMonths = parseNullableNumber(introMonths);
    const nextOrigMin = parseNullableNumber(origMin);
    const nextOrigMax = parseNullableNumber(origMax);
    const nextAnnualFee = parseNullableNumber(annualFee);
    const nextPromo = promoExpiresAt
      ? new Date(`${promoExpiresAt}T23:59:59Z`).toISOString()
      : null;

    if (nextMinApr !== rateCard.minApr) patch.minApr = nextMinApr;
    if (nextMaxApr !== rateCard.maxApr) patch.maxApr = nextMaxApr;
    if (nextBaseRate !== rateCard.baseRate) patch.baseRate = nextBaseRate;
    if (nextIntroApr !== rateCard.introApr) patch.introApr = nextIntroApr;
    if (nextIntroMonths !== rateCard.introMonths) {
      patch.introMonths = nextIntroMonths;
    }
    if (nextOrigMin !== rateCard.originationFeeMinPct) {
      patch.originationFeeMinPct = nextOrigMin;
    }
    if (nextOrigMax !== rateCard.originationFeeMaxPct) {
      patch.originationFeeMaxPct = nextOrigMax;
    }
    if (nextAnnualFee !== rateCard.annualFee) patch.annualFee = nextAnnualFee;
    if (
      (promoExpiresAt || null) !==
      (rateCard.promoExpiresAt ? rateCard.promoExpiresAt.slice(0, 10) : null)
    ) {
      patch.promoExpiresAt = nextPromo;
    }
    if (
      repExampleManuallyEdited &&
      repExampleText.trim() !== rateCard.repExampleText.trim()
    ) {
      patch.repExampleText = repExampleText.trim();
    }

    return patch;
  }, [
    rateCard,
    minApr,
    maxApr,
    baseRate,
    introApr,
    introMonths,
    origMin,
    origMax,
    annualFee,
    promoExpiresAt,
    repExampleText,
    repExampleManuallyEdited,
  ]);

  const hasChanges = React.useMemo(
    () => Object.keys(buildPatch()).length > 0,
    [buildPatch],
  );

  const runPreviewCascade = React.useCallback(
    async (signal?: AbortSignal) => {
      if (!rateCard) return;
      const patch = buildPatch();
      if (Object.keys(patch).length === 0) {
        setPreview(null);
        setError(null);
        return;
      }

      setPreviewing(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/policy/rate-card/${encodeURIComponent(rateCard.id)}/preview-cascade`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal,
            body: JSON.stringify(patch),
          },
        );
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          throw new Error(
            body.error || `Preview failed (HTTP ${res.status})`,
          );
        }
        const data = (await res.json()) as RateCardCascadePreview;
        setPreview(data);
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to compute blast radius preview.',
        );
      } finally {
        setPreviewing(false);
      }
    },
    [rateCard, buildPatch],
  );

  React.useEffect(() => {
    if (!open || !rateCard || !hasChanges) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void runPreviewCascade(controller.signal);
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, rateCard, hasChanges, runPreviewCascade]);

  const handlePublishCascade = async () => {
    if (!rateCard || !hasChanges) return;
    setPublishing(true);
    setError(null);
    try {
      const patch = buildPatch();
      const res = await fetch(
        `/api/policy/rate-card/${encodeURIComponent(rateCard.id)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...patch,
            actorName,
            actorRole,
          }),
        },
      );

      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(
          body.error || `Failed to publish rate update (HTTP ${res.status})`,
        );
      }

      const result = (await res.json()) as RateCardCascadeResult;
      await refreshWorkspaceCounts();
      bumpWorkspaceRevision();

      if (result.affectedCount > 0) {
        toast.warning(
          `Published ${rateCard.productName} v${result.nextVersion}`,
          {
            description: `Flagged ${result.affectedCount} live placement(s) (${result.ownedAffectedCount} owned, ${result.affiliateAffectedCount} partner) as stale rate drift.`,
          },
        );
      } else {
        toast.success(
          `Published ${rateCard.productName} v${result.nextVersion}`,
          {
            description: 'Live rate card updated and logged to the audit chain.',
          },
        );
      }

      onPublished(result);
      onOpenChange(false);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to publish rate card update.',
      );
    } finally {
      setPublishing(false);
    }
  };

  if (!rateCard) return null;

  const showPlShortcut =
    rateCard.product === Product.PERSONAL_LOAN && rateCard.minApr === 7.49;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="xl">
        <DialogHeader>
          <DialogTitle>
            Update {rateCard.productName} rate card (v{rateCard.version} → v
            {rateCard.version + 1})
          </DialogTitle>
          <DialogDescription>
            Preview every live campaign and partner page affected before
            publishing. Impacted placements automatically receive stale rate
            drift alerts and synced disclosures.
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-5">
          {showPlShortcut && (
            <div className="px-3.5 py-2.5 rounded-lg border border-line bg-canvas flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-ink-secondary">
                Simulate a +50 bps floor rate adjustment (
                <span className="font-medium text-ink tabular-nums">
                  7.49% → 7.99% APR
                </span>
                ) to preview affected placements.
              </span>
              <Button
                variant="outline"
                size="xs"
                onClick={() => setMinApr('7.99')}
              >
                Set floor to 7.99%
              </Button>
            </div>
          )}

          {/* Editable Rate Inputs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {rateCard.product === Product.MORTGAGE_PREQUAL && (
              <div>
                <FieldLabel htmlFor="rc-base-rate">Base rate (%)</FieldLabel>
                <Input
                  id="rc-base-rate"
                  type="number"
                  step="0.01"
                  value={baseRate}
                  onChange={(e) => setBaseRate(e.target.value)}
                  className="tabular-nums"
                />
              </div>
            )}

            <div>
              <FieldLabel htmlFor="rc-min-apr">
                {rateCard.product === Product.MORTGAGE_PREQUAL
                  ? 'Published APR (%)'
                  : 'Min APR (%)'}
              </FieldLabel>
              <Input
                id="rc-min-apr"
                type="number"
                step="0.01"
                value={minApr}
                onChange={(e) => setMinApr(e.target.value)}
                className="tabular-nums"
              />
            </div>

            {rateCard.product !== Product.MORTGAGE_PREQUAL && (
              <div>
                <FieldLabel htmlFor="rc-max-apr">Max APR (%)</FieldLabel>
                <Input
                  id="rc-max-apr"
                  type="number"
                  step="0.01"
                  value={maxApr}
                  onChange={(e) => setMaxApr(e.target.value)}
                  className="tabular-nums"
                />
              </div>
            )}

            {rateCard.product === Product.CREDIT_CARD && (
              <>
                <div>
                  <FieldLabel htmlFor="rc-intro-apr">Intro APR (%)</FieldLabel>
                  <Input
                    id="rc-intro-apr"
                    type="number"
                    step="0.01"
                    value={introApr}
                    onChange={(e) => setIntroApr(e.target.value)}
                    className="tabular-nums"
                  />
                </div>
                <div>
                  <FieldLabel htmlFor="rc-intro-months">
                    Intro term (mo)
                  </FieldLabel>
                  <Input
                    id="rc-intro-months"
                    type="number"
                    step="1"
                    value={introMonths}
                    onChange={(e) => setIntroMonths(e.target.value)}
                    className="tabular-nums"
                  />
                </div>
                <div>
                  <FieldLabel htmlFor="rc-annual-fee">
                    Annual fee ($)
                  </FieldLabel>
                  <Input
                    id="rc-annual-fee"
                    type="number"
                    step="1"
                    value={annualFee}
                    onChange={(e) => setAnnualFee(e.target.value)}
                    className="tabular-nums"
                  />
                </div>
              </>
            )}

            {rateCard.product === Product.PERSONAL_LOAN && (
              <>
                <div>
                  <FieldLabel htmlFor="rc-orig-min">
                    Orig. fee min (%)
                  </FieldLabel>
                  <Input
                    id="rc-orig-min"
                    type="number"
                    step="0.1"
                    value={origMin}
                    onChange={(e) => setOrigMin(e.target.value)}
                    className="tabular-nums"
                  />
                </div>
                <div>
                  <FieldLabel htmlFor="rc-orig-max">
                    Orig. fee max (%)
                  </FieldLabel>
                  <Input
                    id="rc-orig-max"
                    type="number"
                    step="0.1"
                    value={origMax}
                    onChange={(e) => setOrigMax(e.target.value)}
                    className="tabular-nums"
                  />
                </div>
              </>
            )}

            <div>
              <FieldLabel htmlFor="rc-promo-exp">Promo expiry</FieldLabel>
              <Input
                id="rc-promo-exp"
                type="date"
                value={promoExpiresAt}
                onChange={(e) => setPromoExpiresAt(e.target.value)}
                className="tabular-nums"
              />
            </div>
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <FieldLabel htmlFor="rc-rep-example" className="mb-0">
                Representative example (Reg Z)
              </FieldLabel>
              {liveRepSync.paymentChanged &&
                rateCard.repMonthlyPayment !== null &&
                liveRepSync.nextPayment !== null && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-info-bg border border-info-border text-[11px] font-medium text-info-text tabular-nums">
                    Auto-synced on publish (
                    {formatCurrency(rateCard.repMonthlyPayment, {
                      decimals: 2,
                    })}{' '}
                    → {formatCurrency(liveRepSync.nextPayment, { decimals: 2 })}
                    /mo)
                  </span>
                )}
            </div>
            <Textarea
              id="rc-rep-example"
              rows={2}
              value={repExampleText}
              onChange={(e) => {
                setRepExampleManuallyEdited(true);
                setRepExampleText(e.target.value);
              }}
              className="min-h-[56px] text-xs"
            />
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-danger-bg border border-danger-border text-xs text-danger-text flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Live Blast Radius Preview */}
          <div className="rounded-lg border border-line overflow-hidden">
            <div className="px-4 py-2.5 bg-canvas border-b border-line flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-ink">
                  Blast radius preview
                </span>
                {preview && (
                  <StatusDot
                    tone={preview.affectedCount > 0 ? 'warning' : 'success'}
                    emphasis="semantic"
                    label={
                      <span className="tabular-nums">
                        {preview.affectedCount} live placement
                        {preview.affectedCount === 1 ? '' : 's'} affected
                      </span>
                    }
                  />
                )}
              </div>
              <Button
                variant="ghost"
                size="xs"
                loading={previewing}
                disabled={!hasChanges}
                onClick={() => void runPreviewCascade()}
              >
                <RefreshCw className="h-3 w-3" />
                Refresh
              </Button>
            </div>

            {!hasChanges ? (
              <div className="p-5 text-center text-xs text-ink-tertiary">
                Edit any rate or term above to inspect affected live ads and
                partner pages.
              </div>
            ) : previewing && !preview ? (
              <div className="p-5 text-center text-xs text-ink-tertiary">
                Checking live owned campaigns and partner pages...
              </div>
            ) : preview ? (
              <div className="p-4 space-y-3">
                {/* Concise Delta Summary */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-3 text-ink-secondary tabular-nums">
                    {preview.changes.map((c) => (
                      <span key={c.field}>
                        <span className="text-ink-tertiary">
                          {formatFieldLabel(c.field)}:
                        </span>{' '}
                        <span className="line-through text-ink-muted">
                          {formatRateCardDeltaValue(c.field, c.from)}
                        </span>{' '}
                        <span className="font-medium text-ink">
                          {formatRateCardDeltaValue(c.field, c.to)}
                        </span>
                      </span>
                    ))}
                  </div>
                  <span className="text-ink-tertiary tabular-nums">
                    {preview.ownedAffectedCount} owned ·{' '}
                    {preview.affiliateAffectedCount} affiliate
                  </span>
                </div>

                {preview.affectedAssets.length === 0 ? (
                  <div className="p-3 rounded-md bg-success-bg border border-success-border text-xs text-success-text">
                    No active placements conflict with this update. Ready to
                    publish cleanly.
                  </div>
                ) : (
                  <div className="border border-line rounded-md overflow-hidden">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-canvas border-b border-line text-ink-tertiary font-medium">
                          <th className="py-2 px-3 font-medium">Placement</th>
                          <th className="py-2 px-3 font-medium">Channel</th>
                          <th className="py-2 px-3 font-medium">
                            Quoted → New
                          </th>
                          <th className="py-2 px-3 font-medium text-right">
                            On publish
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line-subtle">
                        {preview.affectedAssets.map((item) => (
                          <tr key={item.assetId} className="bg-surface">
                            <td className="py-2.5 px-3">
                              <div className="font-medium text-ink">
                                {item.title}
                              </div>
                              <div className="text-[11px] text-ink-tertiary tabular-nums">
                                {item.assetCode}
                                {item.affiliatePartnerName
                                  ? ` · ${item.affiliatePartnerName}`
                                  : ''}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-ink-secondary whitespace-nowrap">
                              {CHANNEL_LABELS[item.channel]}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap tabular-nums">
                              <span className="inline-flex items-center gap-1.5">
                                <span className="text-danger-text line-through">
                                  {item.quotedValue}
                                </span>
                                <ArrowRight className="h-3 w-3 text-ink-muted" />
                                <span className="font-medium text-ink">
                                  {item.expectedValue}
                                </span>
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-right whitespace-nowrap">
                              <StatusDot
                                tone="warning"
                                label="Stale rate drift"
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </DialogBody>

        <DialogFooter>
          <Button
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            variant="primary"
            size="sm"
            loading={publishing}
            disabled={!hasChanges}
            onClick={() => void handlePublishCascade()}
          >
            {preview && preview.affectedCount > 0
              ? `Publish & flag ${preview.affectedCount} stale placement${preview.affectedCount === 1 ? '' : 's'}`
              : 'Publish rate update'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
