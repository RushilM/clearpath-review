'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  Edit3,
  Flame,
  Layers,
  Radar,
} from 'lucide-react';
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
  formatRelativeTime,
} from '@/lib/utils';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
  ProductBadge,
} from '@/components/ui';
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
            className="h-72 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] animate-pulse"
          />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Post-Cascade Summary Banner with 1-Click Links to Newly Flagged Stale Assets */}
      {lastCascade && (
        <Card className="border-[#FECACA] bg-[#FEF2F2]/60">
          <CardContent className="py-3.5 px-4 space-y-2.5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <Flame className="h-5 w-5 text-[#DC2626] shrink-0 mt-0.5" />
                <div>
                  <div className="text-[13px] font-semibold text-[#991B1B]">
                    Rate-Card Cascade Executed — {lastCascade.productName} v
                    {lastCascade.nextVersion} Live
                  </div>
                  <p className="text-xs text-[#7F1D1D] mt-0.5">
                    Atomically flipped{' '}
                    <span className="font-mono font-semibold">
                      {lastCascade.affectedCount}
                    </span>{' '}
                    live asset(s) ({lastCascade.ownedAffectedCount} owned ·{' '}
                    {lastCascade.affiliateAffectedCount} affiliate) to{' '}
                    <span className="font-mono">STALE_RATE_DRIFT</span> with 4h
                    remediation SLAs and pre-drafted partner notices.
                  </p>
                </div>
              </div>
              <Link
                href="/affiliates"
                className="h-8 px-3 rounded-md bg-[#DC2626] text-white hover:bg-[#B91C1C] inline-flex items-center gap-1.5 text-xs font-medium transition-colors"
              >
                <Radar className="h-3.5 w-3.5" />
                Inspect Affiliate Drift
              </Link>
            </div>

            {lastCascade.affectedAssets.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pl-7">
                {lastCascade.affectedAssets.map((item) => (
                  <Link
                    key={item.assetId}
                    href={`/assets/${encodeURIComponent(item.assetId)}`}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-white border border-[#FECACA] hover:bg-[#FEF2F2] text-[11px] font-medium text-[#991B1B] transition-colors"
                  >
                    <span className="font-mono font-semibold">
                      {item.assetCode}
                    </span>
                    <span className="truncate max-w-[180px]">{item.title}</span>
                    <ArrowRight className="h-3 w-3" />
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* 3 Product Rate Cards */}
      {rateCards.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-xs text-[#64748B]">
            <AlertTriangle className="h-5 w-5 text-[#94A3B8] mx-auto mb-2" />
            No live rate cards found in this workspace.
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {rateCards.map((rc) => (
            <Card key={rc.id} className="flex flex-col">
              <CardHeader className="py-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <ProductBadge product={rc.product} />
                    <Badge tone="slate" size="xs" mono>
                      {rc.id} · v{rc.version}
                    </Badge>
                  </div>
                  <CardTitle className="truncate">{rc.productName}</CardTitle>
                </div>

                {canEdit && (
                  <Button
                    variant="primary"
                    size="xs"
                    onClick={() => setEditingCard(rc)}
                  >
                    <Edit3 className="h-3 w-3" />
                    Edit Rate
                  </Button>
                )}
              </CardHeader>

              <CardContent className="flex-1 space-y-4">
                {/* Primary Rate Readout */}
                <div className="p-3 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] space-y-1.5">
                  <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#64748B]">
                    {rc.product === Product.CREDIT_CARD
                      ? 'Intro & Variable Go-To APR'
                      : rc.product === Product.MORTGAGE_PREQUAL
                        ? 'Note Rate & Published APR'
                        : 'Fixed APR Range'}
                  </div>

                  {rc.product === Product.CREDIT_CARD ? (
                    <div className="space-y-0.5">
                      <div className="font-mono text-lg font-bold text-[#0F172A] tabular-nums">
                        {formatApr(rc.introApr, 0)} Intro ({rc.introMonths ?? 0}
                        m)
                      </div>
                      <div className="font-mono text-xs text-[#334155] tabular-nums">
                        Then {formatAprRange(rc.minApr, rc.maxApr)} variable
                      </div>
                    </div>
                  ) : rc.product === Product.MORTGAGE_PREQUAL ? (
                    <div className="space-y-0.5">
                      <div className="font-mono text-lg font-bold text-[#0F172A] tabular-nums">
                        {formatApr(rc.baseRate)} Rate / {formatApr(rc.minApr)}{' '}
                        APR
                      </div>
                      <div className="text-[11px] text-[#475569]">
                        30-Year Fixed Conforming Benchmark
                      </div>
                    </div>
                  ) : (
                    <div className="font-mono text-xl font-bold text-[#0F172A] tabular-nums">
                      {formatAprRange(rc.minApr, rc.maxApr)}
                    </div>
                  )}
                </div>

                {/* Key Terms Grid */}
                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="p-2.5 rounded-md border border-[#E2E8F0] bg-white">
                    <div className="text-[10.5px] text-[#64748B]">
                      {rc.product === Product.CREDIT_CARD
                        ? 'Annual Fee'
                        : rc.product === Product.PERSONAL_LOAN
                          ? 'Origination Fee'
                          : 'Rep. Monthly P&I'}
                    </div>
                    <div className="font-mono font-semibold text-[#0F172A] tabular-nums mt-0.5">
                      {rc.product === Product.CREDIT_CARD
                        ? formatCurrency(rc.annualFee ?? 0)
                        : rc.product === Product.PERSONAL_LOAN
                          ? `${rc.originationFeeMinPct ?? 0}%–${rc.originationFeeMaxPct ?? 0}%`
                          : `${formatCurrency(rc.repMonthlyPayment, { decimals: 2 })}/mo`}
                    </div>
                  </div>

                  <div className="p-2.5 rounded-md border border-[#E2E8F0] bg-white">
                    <div className="text-[10.5px] text-[#64748B]">
                      {rc.repMonthlyPayment !== null &&
                      rc.product === Product.PERSONAL_LOAN
                        ? 'Rep. Payment'
                        : 'Promo Expiry'}
                    </div>
                    <div className="font-mono font-semibold text-[#0F172A] tabular-nums mt-0.5">
                      {rc.repMonthlyPayment !== null &&
                      rc.product === Product.PERSONAL_LOAN
                        ? `${formatCurrency(rc.repMonthlyPayment, { decimals: 2 })}/mo`
                        : rc.promoExpiresAt
                          ? formatDateShort(rc.promoExpiresAt)
                          : 'Evergreen'}
                    </div>
                  </div>
                </div>

                {/* Representative Reg Z Example */}
                <div className="space-y-1">
                  <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#64748B]">
                    Verified Representative Example
                  </div>
                  <p className="text-xs text-[#334155] leading-relaxed bg-[#F8FAFC] border border-[#E2E8F0] rounded-md p-2.5">
                    {rc.repExampleText}
                  </p>
                </div>
              </CardContent>

              <CardFooter className="py-2.5 px-4 text-[11px] text-[#64748B]">
                <span className="inline-flex items-center gap-1.5 font-medium text-[#0F172A]">
                  <Layers className="h-3.5 w-3.5 text-[#2563EB]" />
                  <span className="font-mono tabular-nums">
                    {rc.linkedLiveAssetCount ?? 0}
                  </span>{' '}
                  linked live asset
                  {(rc.linkedLiveAssetCount ?? 0) === 1 ? '' : 's'}
                </span>
                <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                  <Calendar className="h-3 w-3" />
                  Updated {formatRelativeTime(rc.updatedAt)}
                </span>
              </CardFooter>
            </Card>
          ))}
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
