'use client';

import * as React from 'react';
import { Globe } from 'lucide-react';
import { Product, PRODUCT_LABELS } from '@/lib/domain/enums';
import type {
  AffiliatePartnerDTO,
  AssetSummaryDTO,
  DriftEventDTO,
  RateCardEntryDTO,
} from '@/lib/domain/types';
import { cn, formatRelativeTime } from '@/lib/utils';
import { StatusDot, type StatusDotTone } from '@/components/ui';

export interface PartnerWatchlistRow {
  partner: AffiliatePartnerDTO;
  product: Product;
  productLabel: string;
  drifts: DriftEventDTO[];
  linkedAssets: AssetSummaryDTO[];
  rateCard: RateCardEntryDTO | null;
}

interface PartnerScorecardTableProps {
  rows: PartnerWatchlistRow[];
  selectedPartnerId: string | null;
  onSelectPartner: (partnerId: string) => void;
}

function extractFirstApr(text: string | null | undefined): string | null {
  if (!text) return null;
  const aprMatch = text.match(/\b(\d{1,2}\.\d{1,2})%\s*APR\b/i);
  if (aprMatch?.[1]) return `${aprMatch[1]}%`;
  const pctMatch = text.match(/\b(\d{1,2}\.\d{2})%/);
  if (pctMatch?.[1]) return `${pctMatch[1]}%`;
  return null;
}

function getDaysUntil(isoDate: string | null | undefined): number | null {
  if (!isoDate) return null;
  const ms = new Date(isoDate).getTime();
  if (Number.isNaN(ms)) return null;
  return Math.ceil((ms - Date.now()) / 86_400_000);
}

function resolvePartnerStatus(row: PartnerWatchlistRow): {
  tone: StatusDotTone;
  label: string;
} {
  const { partner, drifts, linkedAssets, rateCard } = row;
  const activeDrifts = drifts.filter(
    (d) => d.status === 'OPEN' || d.status === 'REMEDIATION_SENT',
  );

  const hasCloaking =
    partner.hasCloakingFlag ||
    activeDrifts.some(
      (d) => d.driftType === 'CLOAKED_MARKUP' || Boolean(d.cloakingPayload),
    );

  const rateDrift = activeDrifts.find(
    (d) => d.driftType === 'RATE_CARD_CHANGE',
  );
  const firstActiveDrift = activeDrifts[0] ?? null;

  const observedApr =
    extractFirstApr(rateDrift?.observedSnapshot) ??
    extractFirstApr(rateDrift?.summary) ??
    extractFirstApr(firstActiveDrift?.observedSnapshot) ??
    extractFirstApr(firstActiveDrift?.summary);

  const expectedMinApr =
    rateCard?.minApr !== null && rateCard?.minApr !== undefined
      ? `${rateCard.minApr.toFixed(2)}%`
      : null;

  const hasRateMismatch =
    Boolean(rateDrift) ||
    Boolean(
      observedApr && expectedMinApr && observedApr !== expectedMinApr,
    );

  if (hasCloaking && hasRateMismatch) {
    return { tone: 'danger', label: 'Cloaking & rate drift' };
  }

  if (hasCloaking) {
    return { tone: 'danger', label: 'Cloaked markup' };
  }

  if (hasRateMismatch) {
    return {
      tone: 'warning',
      label: observedApr ? `Stale APR (${observedApr})` : 'Stale APR',
    };
  }

  if (activeDrifts.length > 0 && firstActiveDrift) {
    if (firstActiveDrift.status === 'REMEDIATION_SENT') {
      return { tone: 'warning', label: 'Takedown notice sent' };
    }
    if (partner.compModel === 'TIERED_PLACEMENT') {
      return { tone: 'warning', label: 'RESPA steering risk' };
    }
    if (firstActiveDrift.driftType === 'DISCLOSURE_REMOVED') {
      return { tone: 'warning', label: 'Missing disclosure' };
    }
    if (firstActiveDrift.driftType === 'PROMO_EXPIRED') {
      return { tone: 'warning', label: 'Expired promotion' };
    }
    return { tone: 'warning', label: 'Live copy drift' };
  }

  const expiringAsset = linkedAssets.find((a) => {
    if (a.status === 'EXPIRED' || a.status === 'EXPIRING_SOON') return true;
    const days = getDaysUntil(a.expiresAt);
    return days !== null && days <= 14;
  });

  if (expiringAsset) {
    const days = getDaysUntil(expiringAsset.expiresAt);
    if (expiringAsset.status === 'EXPIRED' || (days !== null && days <= 0)) {
      return { tone: 'danger', label: 'Approval expired' };
    }
    if (days !== null) {
      return { tone: 'warning', label: `Expiring in ${days}d` };
    }
    return { tone: 'warning', label: 'Expiring soon' };
  }

  return { tone: 'success', label: 'Compliant' };
}

export function PartnerScorecardTable({
  rows,
  selectedPartnerId,
  onSelectPartner,
}: PartnerScorecardTableProps) {
  const sortedRows = React.useMemo(() => {
    return [...rows].sort((a, b) => {
      if (a.partner.hasCloakingFlag !== b.partner.hasCloakingFlag) {
        return a.partner.hasCloakingFlag ? -1 : 1;
      }
      if (a.partner.activeDriftCount !== b.partner.activeDriftCount) {
        return b.partner.activeDriftCount - a.partner.activeDriftCount;
      }
      if (a.partner.complianceScore !== b.partner.complianceScore) {
        return a.partner.complianceScore - b.partner.complianceScore;
      }
      return a.partner.name.localeCompare(b.partner.name);
    });
  }, [rows]);

  if (sortedRows.length === 0) {
    return (
      <div className="px-6 py-16 text-center space-y-2">
        <Globe className="h-5 w-5 text-ink-muted mx-auto" aria-hidden="true" />
        <p className="text-sm font-medium text-ink">
          No monitored affiliate partners
        </p>
        <p className="text-xs text-ink-tertiary">
          Use Scan URL in the header to inspect an external publisher page.
        </p>
      </div>
    );
  }

  return (
    <div className="w-full overflow-x-auto bg-surface">
      <table className="w-full border-collapse text-left">
        <thead>
          <tr className="border-b border-line bg-canvas">
            <th
              scope="col"
              className="py-3 px-6 text-xs font-medium text-ink-tertiary"
            >
              Partner
            </th>
            <th
              scope="col"
              className="py-3 px-4 text-xs font-medium text-ink-tertiary"
            >
              Product
            </th>
            <th
              scope="col"
              className="py-3 px-4 text-xs font-medium text-ink-tertiary"
            >
              Status
            </th>
            <th
              scope="col"
              className="py-3 px-6 text-xs font-medium text-ink-tertiary text-right"
            >
              Last checked
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line-subtle">
          {sortedRows.map((row) => {
            const isSelected = selectedPartnerId === row.partner.id;
            const status = resolvePartnerStatus(row);

            return (
              <tr
                key={row.partner.id}
                role="button"
                tabIndex={0}
                aria-selected={isSelected}
                onClick={() => onSelectPartner(row.partner.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectPartner(row.partner.id);
                  }
                }}
                className={cn(
                  'transition-colors duration-100 ease-out cursor-pointer focus-visible:outline-none focus-visible:bg-surface-hover',
                  isSelected ? 'bg-surface-active' : 'hover:bg-canvas',
                )}
              >
                <td
                  className={cn(
                    'py-3.5 px-6 text-[13.5px] font-medium text-ink whitespace-nowrap',
                    isSelected
                      ? 'border-l-2 border-l-primary pl-[22px]'
                      : 'border-l-2 border-l-transparent pl-[22px]',
                  )}
                >
                  {row.partner.name}
                </td>
                <td className="py-3.5 px-4 text-[13px] text-ink-secondary whitespace-nowrap">
                  {PRODUCT_LABELS[row.product] ?? row.productLabel}
                </td>
                <td className="py-3.5 px-4 whitespace-nowrap">
                  <StatusDot
                    tone={status.tone}
                    label={
                      <span className="tabular-nums text-[13px] font-normal text-ink">
                        {status.label}
                      </span>
                    }
                  />
                </td>
                <td className="py-3.5 px-6 text-xs text-ink-tertiary text-right tabular-nums whitespace-nowrap">
                  {formatRelativeTime(row.partner.lastScannedAt)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
