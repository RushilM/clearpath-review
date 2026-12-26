'use client';

import * as React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Flame,
  Globe,
  RefreshCw,
  Zap,
} from 'lucide-react';
import { Product } from '@/lib/domain/enums';
import type {
  RateCardCascadePreview,
  RateCardCascadeResult,
  RateCardEntryDTO,
} from '@/lib/domain/types';
import { formatApr, formatCurrency } from '@/lib/utils';
import {
  Badge,
  Button,
  ChannelBadge,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FieldLabel,
  Input,
  StatusBadge,
  Textarea,
  useToast,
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
  const { toast } = useToast();
  const { actorName, actorRole, markStepDone, refreshWorkspaceCounts, bumpWorkspaceRevision } =
    useWorkspace();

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

  const [preview, setPreview] = React.useState<RateCardCascadePreview | null>(
    null,
  );
  const [previewing, setPreviewing] = React.useState(false);
  const [publishing, setPublishing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // Sync form fields when modal opens for a rate card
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
    setPreview(null);
    setError(null);
  }, [open, rateCard]);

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
    if (nextIntroMonths !== rateCard.introMonths)
      patch.introMonths = nextIntroMonths;
    if (nextOrigMin !== rateCard.originationFeeMinPct)
      patch.originationFeeMinPct = nextOrigMin;
    if (nextOrigMax !== rateCard.originationFeeMaxPct)
      patch.originationFeeMaxPct = nextOrigMax;
    if (nextAnnualFee !== rateCard.annualFee) patch.annualFee = nextAnnualFee;
    if (
      (promoExpiresAt || null) !==
      (rateCard.promoExpiresAt ? rateCard.promoExpiresAt.slice(0, 10) : null)
    ) {
      patch.promoExpiresAt = nextPromo;
    }
    if (repExampleText.trim() !== rateCard.repExampleText.trim()) {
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
            body.error || `Preview cascade failed (HTTP ${res.status})`,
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

  // Auto-preview blast radius 300ms after rate field edits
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
      markStepDone('rate-card-cascade');
      await refreshWorkspaceCounts();
      bumpWorkspaceRevision();

      toast({
        title: `Published ${rateCard.productName} Rate Card v${result.nextVersion}`,
        description:
          result.affectedCount > 0
            ? `Blast Radius Cascade flagged ${result.affectedCount} stale asset(s) (${result.ownedAffectedCount} owned, ${result.affiliateAffectedCount} affiliate) with 4h drift SLAs.`
            : 'Live rate card updated and logged to SHA-256 audit chain.',
        variant: result.affectedCount > 0 ? 'warning' : 'success',
      });

      onPublished(result);
      onOpenChange(false);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to execute rate-card cascade.',
      );
    } finally {
      setPublishing(false);
    }
  };

  if (!rateCard) return null;

  const showPlDemoShortcut =
    rateCard.product === Product.PERSONAL_LOAN && rateCard.minApr === 7.49;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="xl">
        <DialogHeader>
          <div className="flex items-center gap-2 flex-wrap">
            <Badge tone="slate" size="xs" mono>
              {rateCard.id} · v{rateCard.version} → v{rateCard.version + 1}
            </Badge>
            <DialogTitle>
              Edit Live Rate Card &amp; Preview Blast Radius —{' '}
              {rateCard.productName}
            </DialogTitle>
          </div>
          <DialogDescription>
            Updating ClearPath&apos;s authoritative rate card atomically detects
            every live owned landing page and third-party affiliate widget
            quoting superseded APRs/fees and flips them to{' '}
            <span className="font-mono text-[#B91C1C]">STALE_RATE_DRIFT</span>{' '}
            with pre-drafted remediation notices.
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-5">
          {/* Quick Demo Shortcut for the signature 7.49% -> 7.99% flow */}
          {showPlDemoShortcut && (
            <div className="p-3 rounded-md bg-[#EFF6FF] border border-[#BFDBFE] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs text-[#1E3A8A]">
                <Zap className="h-4 w-4 text-[#2563EB] shrink-0" />
                <span>
                  <span className="font-semibold">
                    Founder Demo Scenario:
                  </span>{' '}
                  Simulate a +50 bps Personal Loan floor rate increase (
                  <span className="font-mono">7.49% → 7.99% APR</span>) to watch
                  owned &amp; CreditWisely affiliate assets cascade live.
                </span>
              </div>
              <Button
                variant="primary"
                size="xs"
                onClick={() => setMinApr('7.99')}
              >
                Set Min APR to 7.99%
              </Button>
            </div>
          )}

          {/* Editable Rate Inputs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {rateCard.product === Product.MORTGAGE_PREQUAL && (
              <div>
                <FieldLabel htmlFor="rc-base-rate">Base Rate (%)</FieldLabel>
                <Input
                  id="rc-base-rate"
                  type="number"
                  step="0.01"
                  value={baseRate}
                  onChange={(e) => setBaseRate(e.target.value)}
                  className="font-mono tabular-nums"
                />
              </div>
            )}

            <div>
              <FieldLabel htmlFor="rc-min-apr">
                {rateCard.product === Product.MORTGAGE_PREQUAL
                  ? 'Published APR (%)'
                  : 'Min / Floor APR (%)'}
              </FieldLabel>
              <Input
                id="rc-min-apr"
                type="number"
                step="0.01"
                value={minApr}
                onChange={(e) => setMinApr(e.target.value)}
                className="font-mono tabular-nums"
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
                  className="font-mono tabular-nums"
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
                    className="font-mono tabular-nums"
                  />
                </div>
                <div>
                  <FieldLabel htmlFor="rc-intro-months">
                    Intro Term (Mo)
                  </FieldLabel>
                  <Input
                    id="rc-intro-months"
                    type="number"
                    step="1"
                    value={introMonths}
                    onChange={(e) => setIntroMonths(e.target.value)}
                    className="font-mono tabular-nums"
                  />
                </div>
                <div>
                  <FieldLabel htmlFor="rc-annual-fee">
                    Annual Fee ($)
                  </FieldLabel>
                  <Input
                    id="rc-annual-fee"
                    type="number"
                    step="1"
                    value={annualFee}
                    onChange={(e) => setAnnualFee(e.target.value)}
                    className="font-mono tabular-nums"
                  />
                </div>
              </>
            )}

            {rateCard.product === Product.PERSONAL_LOAN && (
              <>
                <div>
                  <FieldLabel htmlFor="rc-orig-min">
                    Orig Fee Min (%)
                  </FieldLabel>
                  <Input
                    id="rc-orig-min"
                    type="number"
                    step="0.1"
                    value={origMin}
                    onChange={(e) => setOrigMin(e.target.value)}
                    className="font-mono tabular-nums"
                  />
                </div>
                <div>
                  <FieldLabel htmlFor="rc-orig-max">
                    Orig Fee Max (%)
                  </FieldLabel>
                  <Input
                    id="rc-orig-max"
                    type="number"
                    step="0.1"
                    value={origMax}
                    onChange={(e) => setOrigMax(e.target.value)}
                    className="font-mono tabular-nums"
                  />
                </div>
              </>
            )}

            <div>
              <FieldLabel htmlFor="rc-promo-exp">Promo Expiry</FieldLabel>
              <Input
                id="rc-promo-exp"
                type="date"
                value={promoExpiresAt}
                onChange={(e) => setPromoExpiresAt(e.target.value)}
                className="font-mono text-xs tabular-nums"
              />
            </div>
          </div>

          <div>
            <FieldLabel htmlFor="rc-rep-example">
              Representative Payment Example (Reg Z Verified)
            </FieldLabel>
            <Textarea
              id="rc-rep-example"
              rows={2}
              value={repExampleText}
              onChange={(e) => setRepExampleText(e.target.value)}
              className="min-h-[56px] text-xs"
            />
          </div>

          {error && (
            <div className="p-3 rounded-md bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C] flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Live Blast Radius Cascade Impact Preview */}
          <div className="rounded-lg border border-[#E2E8F0] overflow-hidden">
            <div className="px-4 py-2.5 bg-[#F8FAFC] border-b border-[#E2E8F0] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Flame
                  className={
                    preview && preview.affectedCount > 0
                      ? 'h-4 w-4 text-[#DC2626]'
                      : 'h-4 w-4 text-[#64748B]'
                  }
                />
                <span className="text-xs font-semibold text-[#0F172A]">
                  Live Blast Radius Impact Preview
                </span>
              </div>
              <Button
                variant="ghost"
                size="xs"
                loading={previewing}
                disabled={!hasChanges}
                onClick={() => void runPreviewCascade()}
              >
                <RefreshCw className="h-3 w-3" />
                Recalculate
              </Button>
            </div>

            {!hasChanges ? (
              <div className="p-5 text-center text-xs text-[#64748B]">
                Modify any APR, base rate, fee, or promotional term above to
                calculate the exact blast radius across live owned &amp;
                affiliate assets.
              </div>
            ) : previewing && !preview ? (
              <div className="p-5 text-center text-xs text-[#64748B]">
                Scanning live approved owned pages and affiliate placements...
              </div>
            ) : preview ? (
              <div className="p-4 space-y-3.5">
                {/* Summary Metric Pills */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {preview.changes.map((c) => (
                      <Badge key={c.field} tone="blue" size="sm" mono>
                        {c.field}: {formatRateCardDeltaValue(c.field, c.from)} →{' '}
                        {formatRateCardDeltaValue(c.field, c.to)}
                      </Badge>
                    ))}
                  </div>

                  <div className="flex items-center gap-2 text-xs">
                    <Badge
                      tone={preview.affectedCount > 0 ? 'rose' : 'emerald'}
                      size="sm"
                      mono
                    >
                      {preview.affectedCount} Asset
                      {preview.affectedCount === 1 ? '' : 's'} Affected
                    </Badge>
                    <Badge tone="neutral" size="xs" mono>
                      <Building2 className="h-3 w-3" />
                      {preview.ownedAffectedCount} Owned
                    </Badge>
                    <Badge tone="amber" size="xs" mono>
                      <Globe className="h-3 w-3" />
                      {preview.affiliateAffectedCount} Affiliate
                    </Badge>
                  </div>
                </div>

                {preview.affectedAssets.length === 0 ? (
                  <div className="p-3 rounded-md bg-[#ECFDF5] border border-[#A7F3D0] text-xs text-[#047857]">
                    No live approved assets conflict with this rate change. Safe
                    to publish cleanly.
                  </div>
                ) : (
                  <div className="border border-[#E2E8F0] rounded-md overflow-hidden">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[10.5px] font-semibold uppercase tracking-wider text-[#64748B]">
                          <th className="py-2 px-3">Impacted Asset</th>
                          <th className="py-2 px-2.5">Source / Channel</th>
                          <th className="py-2 px-2.5">Live Quoted → New</th>
                          <th className="py-2 px-3">Action on Publish</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F1F5F9]">
                        {preview.affectedAssets.map((item) => (
                          <tr key={item.assetId} className="bg-white">
                            <td className="py-2.5 px-3">
                              <div className="font-mono text-[10.5px] text-[#64748B]">
                                {item.assetCode}
                              </div>
                              <div className="font-medium text-[#0F172A]">
                                {item.title}
                              </div>
                              <div className="text-[11px] text-[#64748B] mt-0.5">
                                {item.reason}
                              </div>
                            </td>
                            <td className="py-2.5 px-2.5">
                              <div className="flex flex-col gap-1 items-start">
                                <ChannelBadge channel={item.channel} />
                                <span className="text-[11px] text-[#334155]">
                                  {item.affiliatePartnerName || 'Internal Owned'}
                                </span>
                              </div>
                            </td>
                            <td className="py-2.5 px-2.5 whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                                <span className="text-[#B91C1C] line-through">
                                  {item.quotedValue}
                                </span>
                                <ArrowRight className="h-3 w-3 text-[#94A3B8]" />
                                <span className="text-[#047857] font-semibold">
                                  {item.expectedValue}
                                </span>
                              </div>
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <div className="flex items-center gap-1.5">
                                <StatusBadge
                                  status={item.currentStatus}
                                  size="xs"
                                />
                                <ArrowRight className="h-3 w-3 text-[#94A3B8]" />
                                <Badge tone="rose" size="xs" dot>
                                  Stale Rate Drift (4h SLA)
                                </Badge>
                              </div>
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
            variant={
              preview && preview.affectedCount > 0 ? 'destructive' : 'primary'
            }
            size="sm"
            loading={publishing}
            disabled={!hasChanges}
            onClick={handlePublishCascade}
          >
            <Flame className="h-3.5 w-3.5" />
            {preview && preview.affectedCount > 0
              ? `Publish Rate & Flag ${preview.affectedCount} Stale Asset${preview.affectedCount === 1 ? '' : 's'}`
              : 'Publish Rate Card Update'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
