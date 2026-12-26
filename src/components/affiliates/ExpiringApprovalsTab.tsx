'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowRight, CalendarClock, CheckCircle2 } from 'lucide-react';
import type { AssetSummaryDTO } from '@/lib/domain/types';
import { cn, formatDateShort } from '@/lib/utils';
import {
  Badge,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ChannelBadge,
  ProductBadge,
  StatusBadge,
} from '@/components/ui';

interface ExpiringApprovalsTabProps {
  expiringAssets: AssetSummaryDTO[];
}

function getDaysRemaining(expiresAt: string | null): number | null {
  if (!expiresAt) return null;
  const target = new Date(expiresAt).getTime();
  if (Number.isNaN(target)) return null;
  return Math.ceil((target - Date.now()) / 86_400_000);
}

export function ExpiringApprovalsTab({
  expiringAssets,
}: ExpiringApprovalsTabProps) {
  const sorted = React.useMemo(() => {
    return [...expiringAssets].sort((a, b) => {
      const da = a.expiresAt ? new Date(a.expiresAt).getTime() : Infinity;
      const db = b.expiresAt ? new Date(b.expiresAt).getTime() : Infinity;
      return da - db;
    });
  }, [expiringAssets]);

  return (
    <Card>
      <CardHeader className="py-3">
        <div>
          <CardTitle>
            Expiring &amp; Expired Promotional Approvals ({sorted.length})
          </CardTitle>
          <p className="text-xs text-[#64748B] mt-0.5">
            Prevents &ldquo;approve &amp; forget&rdquo; liability by tracking
            promotional APR expiration dates and 90-day compliance re-attestation
            windows.
          </p>
        </div>
      </CardHeader>

      {sorted.length === 0 ? (
        <CardContent className="py-12 text-center space-y-2">
          <CheckCircle2 className="h-6 w-6 text-[#059669] mx-auto" />
          <div className="text-[13px] font-semibold text-[#0F172A]">
            No expiring or expired approvals
          </div>
          <p className="text-xs text-[#64748B]">
            All approved ClearPath assets are comfortably within their valid
            promotional window.
          </p>
        </CardContent>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                <th className="py-2.5 px-4">Asset</th>
                <th className="py-2.5 px-3">Product / Channel</th>
                <th className="py-2.5 px-3">Partner / Source</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">Expiration Date</th>
                <th className="py-2.5 px-3">Window Remaining</th>
                <th className="py-2.5 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9] text-xs">
              {sorted.map((asset) => {
                const days = getDaysRemaining(asset.expiresAt);
                const isExpired =
                  asset.status === 'EXPIRED' || (days !== null && days <= 0);
                return (
                  <tr key={asset.id} className="hover:bg-[#F8FAFC]">
                    <td className="py-3 px-4">
                      <div className="font-mono text-[10.5px] text-[#64748B]">
                        {asset.assetCode}
                      </div>
                      <div className="font-medium text-[#0F172A]">
                        {asset.title}
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex items-center gap-1 flex-wrap">
                        <ProductBadge product={asset.product} />
                        <ChannelBadge channel={asset.channel} />
                      </div>
                    </td>
                    <td className="py-3 px-3 text-[#334155]">
                      {asset.affiliatePartnerName || 'Internal Owned'}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <StatusBadge status={asset.status} size="xs" />
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap font-mono text-[11.5px] tabular-nums text-[#334155]">
                      {formatDateShort(asset.expiresAt)}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      {days === null ? (
                        <span className="text-[#94A3B8]">—</span>
                      ) : isExpired ? (
                        <Badge tone="rose" size="xs" mono>
                          <CalendarClock className="h-3 w-3" />
                          EXPIRED ({Math.abs(days)}d ago)
                        </Badge>
                      ) : (
                        <Badge
                          tone={days <= 14 ? 'amber' : 'neutral'}
                          size="xs"
                          mono
                        >
                          <CalendarClock className="h-3 w-3" />
                          {days}d remaining
                        </Badge>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <Link
                        href={`/assets/${encodeURIComponent(asset.id)}`}
                        className={cn(
                          'inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-xs font-medium text-[#0F172A] transition-colors',
                        )}
                      >
                        Open Workbench
                        <ArrowRight className="h-3 w-3 text-[#64748B]" />
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
