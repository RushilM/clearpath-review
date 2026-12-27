'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowUpRight, CheckCircle2, RefreshCw } from 'lucide-react';
import { Channel, PRODUCT_LABELS } from '@/lib/domain/enums';
import type { AffiliatePartnerDTO, AssetSummaryDTO } from '@/lib/domain/types';
import { formatDateShort } from '@/lib/utils';
import { Button, StatusDot, type StatusDotTone } from '@/components/ui';

interface ExpiringApprovalsTabProps {
  expiringAssets: AssetSummaryDTO[];
  partners?: AffiliatePartnerDTO[];
  onSelectPartner?: (partnerId: string) => void;
}

function getDaysRemaining(expiresAt: string | null): number | null {
  if (!expiresAt) return null;
  const target = new Date(expiresAt).getTime();
  if (Number.isNaN(target)) return null;
  return Math.ceil((target - Date.now()) / 86_400_000);
}

function resolveExpiryStatus(asset: AssetSummaryDTO): {
  tone: StatusDotTone;
  label: string;
} {
  const days = getDaysRemaining(asset.expiresAt);
  if (asset.status === 'EXPIRED' || (days !== null && days <= 0)) {
    const overdue = days !== null ? Math.abs(days) : 0;
    return {
      tone: 'danger',
      label: overdue > 0 ? `Expired (${overdue}d ago)` : 'Expired',
    };
  }
  if (days !== null) {
    return {
      tone: days <= 14 ? 'warning' : 'success',
      label: `Expiring in ${days}d`,
    };
  }
  return { tone: 'warning', label: 'Expiring soon' };
}

export function ExpiringApprovalsTab({
  expiringAssets,
  partners = [],
  onSelectPartner,
}: ExpiringApprovalsTabProps) {
  const partnersById = React.useMemo(() => {
    const map = new Map<string, AffiliatePartnerDTO>();
    for (const p of partners) {
      map.set(p.id, p);
    }
    return map;
  }, [partners]);

  const sorted = React.useMemo(() => {
    return [...expiringAssets].sort((a, b) => {
      const da = a.expiresAt ? new Date(a.expiresAt).getTime() : Infinity;
      const db = b.expiresAt ? new Date(b.expiresAt).getTime() : Infinity;
      return da - db;
    });
  }, [expiringAssets]);

  if (sorted.length === 0) {
    return (
      <div className="px-6 py-16 text-center space-y-2 bg-surface">
        <CheckCircle2
          className="h-5 w-5 text-success mx-auto"
          aria-hidden="true"
        />
        <p className="text-sm font-medium text-ink">
          No expiring or expired approvals
        </p>
        <p className="text-xs text-ink-tertiary">
          All approved placements are currently within their valid promotional
          window.
        </p>
      </div>
    );
  }

  return (
    <div className="w-full overflow-x-auto bg-surface">
      <table className="table-fixed w-full min-w-[880px] border-collapse text-left">
        <thead>
          <tr className="border-b border-line bg-canvas">
            <th
              scope="col"
              className="py-3 px-6 text-xs font-medium text-ink-tertiary"
            >
              Placement
            </th>
            <th
              scope="col"
              className="w-[124px] py-3 px-4 text-xs font-medium text-ink-tertiary"
            >
              Product
            </th>
            <th
              scope="col"
              className="w-[136px] py-3 px-4 text-xs font-medium text-ink-tertiary"
            >
              Partner
            </th>
            <th
              scope="col"
              className="w-[136px] py-3 px-4 text-xs font-medium text-ink-tertiary"
            >
              Status
            </th>
            <th
              scope="col"
              className="w-[96px] py-3 px-4 text-xs font-medium text-ink-tertiary"
            >
              Expiration
            </th>
            <th
              scope="col"
              className="w-[180px] py-3 px-4 text-xs font-medium text-ink-tertiary text-right"
            >
              Action
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line-subtle">
          {sorted.map((asset) => {
            const status = resolveExpiryStatus(asset);
            const isAffiliate =
              Boolean(asset.affiliatePartnerId) ||
              asset.channel === Channel.AFFILIATE_PAGE;
            const partner = asset.affiliatePartnerId
              ? partnersById.get(asset.affiliatePartnerId)
              : undefined;

            return (
              <tr
                key={asset.id}
                className="hover:bg-canvas transition-colors duration-100 ease-out"
              >
                <td className="py-3.5 px-6 min-w-0">
                  <Link
                    href={`/assets/${encodeURIComponent(asset.id)}`}
                    className="block text-[13.5px] font-medium text-ink hover:underline truncate"
                  >
                    {asset.title}
                  </Link>
                  <div className="text-xs text-ink-tertiary tabular-nums truncate">
                    {asset.assetCode}
                  </div>
                </td>
                <td className="py-3.5 px-4 text-[13px] text-ink-secondary truncate">
                  {PRODUCT_LABELS[asset.product]}
                </td>
                <td className="py-3.5 px-4 text-[13px] text-ink-secondary truncate">
                  {asset.affiliatePartnerId && onSelectPartner ? (
                    <button
                      type="button"
                      onClick={() => onSelectPartner(asset.affiliatePartnerId!)}
                      className="text-left text-ink-secondary hover:text-ink hover:underline truncate max-w-full cursor-pointer"
                    >
                      {asset.affiliatePartnerName || partner?.name || 'Affiliate partner'}
                    </button>
                  ) : (
                    asset.affiliatePartnerName || 'Internal owned'
                  )}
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
                <td className="py-3.5 px-4 text-xs text-ink-secondary tabular-nums whitespace-nowrap">
                  {formatDateShort(asset.expiresAt)}
                </td>
                <td className="py-3.5 px-4 text-right whitespace-nowrap">
                  <div className="inline-flex items-center justify-end gap-1.5">
                    {!isAffiliate ? (
                      <Link
                        href={`/submit?revise=${encodeURIComponent(asset.id)}`}
                        className="h-7 px-2.5 rounded-md border border-line bg-surface hover:bg-surface-hover hover:border-line-strong text-xs font-medium text-ink inline-flex items-center gap-1 transition-colors duration-100"
                      >
                        <RefreshCw className="h-3 w-3 text-ink-tertiary" />
                        Renew Copy
                      </Link>
                    ) : partner?.portalToken ? (
                      <Link
                        href={`/partner/${encodeURIComponent(partner.portalToken)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-7 px-2.5 rounded-md border border-line bg-surface hover:bg-surface-hover hover:border-line-strong text-xs font-medium text-ink inline-flex items-center gap-1 transition-colors duration-100"
                      >
                        Partner Portal
                        <ArrowUpRight className="h-3 w-3 text-ink-tertiary" />
                      </Link>
                    ) : asset.affiliatePartnerId && onSelectPartner ? (
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={() => onSelectPartner(asset.affiliatePartnerId!)}
                      >
                        Inspect Partner
                      </Button>
                    ) : null}
                    <Link
                      href={`/assets/${encodeURIComponent(asset.id)}`}
                      className="h-7 px-2 rounded-md text-xs font-medium text-ink-secondary hover:text-ink hover:bg-surface-hover inline-flex items-center transition-colors duration-100"
                    >
                      View
                    </Link>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
