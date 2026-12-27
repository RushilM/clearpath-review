'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { Product } from '@/lib/domain/enums';
import type {
  RateCardCascadeResult,
  RateCardEntryDTO,
} from '@/lib/domain/types';
import {
  formatApr,
  formatAprRange,
  formatCurrency,
  formatDateShort,
} from '@/lib/utils';
import { Button, StatusDot } from '@/components/ui';
import { useWorkspace } from '@/components/shell';
import { BlastRadiusModal } from '@/components/policy/BlastRadiusModal';

interface RateCardTabProps {
  rateCards: RateCardEntryDTO[];
  loading: boolean;
  canEdit: boolean;
  onRateCardUpdated: () => Promise<void>;
}

export function RateCardTab({
  rateCards,
  loading,
  canEdit,
  onRateCardUpdated,
}: RateCardTabProps) {
  const { setPersona } = useWorkspace();
  const [editingCard, setEditingCard] = React.useState<RateCardEntryDTO | null>(
    null,
  );
  const [lastCascade, setLastCascade] =
    React.useState<RateCardCascadeResult | null>(null);

  const handlePublished = async (result: RateCardCascadeResult) => {
    setLastCascade(result);
    await onRateCardUpdated();
  };

  if (loading) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {[1, 2, 3].map((k) => (
          <div
            key={k}
            className="h-64 rounded-lg border border-line bg-canvas animate-pulse"
          />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Quiet Read-Only Indicator for Marketer / Affiliate Ops */}
      {!canEdit && (
        <div className="rounded-lg border border-line bg-canvas px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-ink-secondary">
            <span className="inline-flex items-center px-2 py-0.5 rounded-full border border-line bg-surface text-[11px] font-medium text-ink-secondary">
              Read-only
            </span>
            <span>
              Rate cards are authoritative policy data. Switch to Compliance or
              Legal to edit rates and run a Blast Radius cascade.
            </span>
          </div>
          <Button
            variant="outline"
            size="xs"
            onClick={() =>
              setPersona('COMPLIANCE_REVIEWER', { stayOnCurrentPage: true })
            }
          >
            Switch to Compliance
          </Button>
        </div>
      )}

      {/* Post-Cascade Summary Callout */}
      {lastCascade && (
        <div className="rounded-lg border border-warning-border bg-warning-bg p-4 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <StatusDot
                tone="warning"
                emphasis="semantic"
                label={`${lastCascade.productName} rate card v${lastCascade.nextVersion} published`}
              />
              <p className="text-xs text-ink-secondary leading-relaxed tabular-nums">
                Flagged {lastCascade.affectedCount} live placement
                {lastCascade.affectedCount === 1 ? '' : 's'} (
                {lastCascade.ownedAffectedCount} owned ·{' '}
                {lastCascade.affiliateAffectedCount} affiliate) as stale rate
                drift with 4-hour remediation SLAs.
              </p>
            </div>
            <Link
              href="/affiliates"
              className="h-7 px-2.5 rounded-md border border-line bg-surface hover:bg-surface-hover text-xs font-medium text-ink inline-flex items-center gap-1 transition-colors duration-100"
            >
              Inspect partner drift
              <ArrowUpRight className="h-3.5 w-3.5 text-ink-tertiary" />
            </Link>
          </div>

          {lastCascade.affectedAssets.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {lastCascade.affectedAssets.map((item) => (
                <Link
                  key={item.assetId}
                  href={`/assets/${encodeURIComponent(item.assetId)}`}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-surface border border-line hover:border-line-strong text-xs text-ink transition-colors duration-100"
                >
                  <span className="text-ink-tertiary tabular-nums">
                    {item.assetCode}
                  </span>
                  <span className="truncate max-w-[180px] font-medium">
                    {item.title}
                  </span>
                  <ArrowUpRight className="h-3 w-3 text-ink-tertiary shrink-0" />
                </Link>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Flat Hairline Product Rate Cards */}
      {rateCards.length === 0 ? (
        <div className="rounded-lg border border-line bg-surface py-12 text-center text-xs text-ink-tertiary">
          No active rate cards found in this workspace.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {rateCards.map((rc) => {
            const linkedCount = rc.linkedLiveAssetCount ?? 0;

            return (
              <section
                key={rc.id}
                className="rounded-lg border border-line bg-surface flex flex-col justify-between"
              >
                <div className="p-5 space-y-4">
                  {/* Card Header */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="text-[15px] font-semibold text-ink truncate">
                        {rc.productName}
                      </h2>
                      <p className="text-xs text-ink-tertiary tabular-nums mt-0.5">
                        Version v{rc.version} · Effective{' '}
                        {formatDateShort(rc.effectiveAt)}
                      </p>
                    </div>

                    {canEdit ? (
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={() => setEditingCard(rc)}
                      >
                        Update Rate
                      </Button>
                    ) : (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full border border-line bg-canvas text-[11px] font-medium text-ink-tertiary shrink-0">
                        Read-only
                      </span>
                    )}
                  </div>

                  {/* Primary APR Readout */}
                  <div className="pt-3 border-t border-line-subtle space-y-1">
                    <div className="text-xs text-ink-tertiary">
                      {rc.product === Product.CREDIT_CARD
                        ? 'Intro & variable APR'
                        : rc.product === Product.MORTGAGE_PREQUAL
                          ? 'Note rate & published APR'
                          : 'Fixed APR range'}
                    </div>

                    {rc.product === Product.CREDIT_CARD ? (
                      <div>
                        <div className="text-xl font-semibold text-ink tabular-nums tracking-[-0.02em]">
                          {formatApr(rc.introApr, 0)} intro (
                          {rc.introMonths ?? 0} mo)
                        </div>
                        <div className="text-xs text-ink-secondary tabular-nums mt-0.5">
                          Then {formatAprRange(rc.minApr, rc.maxApr)} variable
                        </div>
                      </div>
                    ) : rc.product === Product.MORTGAGE_PREQUAL ? (
                      <div>
                        <div className="text-xl font-semibold text-ink tabular-nums tracking-[-0.02em]">
                          {formatApr(rc.baseRate)} / {formatApr(rc.minApr)} APR
                        </div>
                        <div className="text-xs text-ink-secondary mt-0.5">
                          30-year fixed conforming benchmark
                        </div>
                      </div>
                    ) : (
                      <div className="text-xl font-semibold text-ink tabular-nums tracking-[-0.02em]">
                        {formatAprRange(rc.minApr, rc.maxApr)}
                      </div>
                    )}
                  </div>

                  {/* Representative Terms & Payment */}
                  <dl className="grid grid-cols-2 gap-3 pt-3 border-t border-line-subtle text-xs">
                    <div>
                      <dt className="text-ink-tertiary">
                        {rc.product === Product.CREDIT_CARD
                          ? 'Annual fee'
                          : rc.product === Product.PERSONAL_LOAN
                            ? 'Origination fee'
                            : 'Monthly P&I'}
                      </dt>
                      <dd className="font-medium text-ink tabular-nums mt-0.5">
                        {rc.product === Product.CREDIT_CARD
                          ? formatCurrency(rc.annualFee ?? 0)
                          : rc.product === Product.PERSONAL_LOAN
                            ? `${rc.originationFeeMinPct ?? 0}%–${rc.originationFeeMaxPct ?? 0}%`
                            : `${formatCurrency(rc.repMonthlyPayment, { decimals: 2 })}/mo`}
                      </dd>
                    </div>

                    <div>
                      <dt className="text-ink-tertiary">
                        {rc.product === Product.PERSONAL_LOAN &&
                        rc.repMonthlyPayment !== null
                          ? 'Rep. payment'
                          : 'Promo expiry'}
                      </dt>
                      <dd className="font-medium text-ink tabular-nums mt-0.5">
                        {rc.product === Product.PERSONAL_LOAN &&
                        rc.repMonthlyPayment !== null
                          ? `${formatCurrency(rc.repMonthlyPayment, { decimals: 2 })}/mo`
                          : rc.promoExpiresAt
                            ? formatDateShort(rc.promoExpiresAt)
                            : 'Evergreen'}
                      </dd>
                    </div>
                  </dl>

                  {/* Representative Reg Z Example */}
                  <div className="rounded-md border border-line-subtle bg-canvas p-3">
                    <div className="text-[11.5px] font-medium text-ink-tertiary mb-1">
                      Representative example
                    </div>
                    <p className="text-xs text-ink-secondary leading-relaxed">
                      {rc.repExampleText}
                    </p>
                  </div>
                </div>

                {/* Footer Metadata */}
                <div className="px-5 py-3 border-t border-line-subtle bg-canvas rounded-b-lg flex items-center justify-between gap-2 text-xs text-ink-tertiary tabular-nums">
                  <span>
                    {linkedCount} live placement{linkedCount === 1 ? '' : 's'}
                  </span>
                  <span>Updated {formatDateShort(rc.updatedAt)}</span>
                </div>
              </section>
            );
          })}
        </div>
      )}

      <BlastRadiusModal
        open={Boolean(editingCard)}
        onOpenChange={(open) => {
          if (!open) setEditingCard(null);
        }}
        rateCard={editingCard}
        onPublished={handlePublished}
      />
    </div>
  );
}
