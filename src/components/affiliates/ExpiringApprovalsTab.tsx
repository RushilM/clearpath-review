'use client';

import * as React from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { ArrowUpRight, CheckCircle2 } from 'lucide-react';
import { PRODUCT_LABELS } from '@/lib/domain/enums';
import type { AssetSummaryDTO } from '@/lib/domain/types';
import { formatDateShort } from '@/lib/utils';
import { Button, StatusDot, type StatusDotTone } from '@/components/ui';
import { useWorkspace } from '@/components/shell';

interface ExpiringApprovalsTabProps {
  expiringAssets: AssetSummaryDTO[];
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
}: ExpiringApprovalsTabProps) {
  const { actorName, actorRole } = useWorkspace();
  const [requestingId, setRequestingId] = React.useState<string | null>(null);
  const [requestedIds, setRequestedIds] = React.useState<Set<string>>(
    () => new Set(),
  );

  const sorted = React.useMemo(() => {
    return [...expiringAssets].sort((a, b) => {
      const da = a.expiresAt ? new Date(a.expiresAt).getTime() : Infinity;
      const db = b.expiresAt ? new Date(b.expiresAt).getTime() : Infinity;
      return da - db;
    });
  }, [expiringAssets]);

  const handleRequestRenewal = async (asset: AssetSummaryDTO) => {
    setRequestingId(asset.id);
    try {
      const expiryLabel = asset.expiresAt
        ? formatDateShort(asset.expiresAt)
        : 'upcoming window';
      const res = await fetch(
        `/api/assets/${encodeURIComponent(asset.id)}/comments`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            authorName: actorName,
            authorRole: actorRole,
            body: `Renewal re-attestation requested for ${asset.assetCode} ahead of promotional approval expiration (${expiryLabel}).`,
          }),
        },
      );

      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(
          body.error || `Renewal request failed (HTTP ${res.status})`,
        );
      }

      setRequestedIds((prev) => {
        const next = new Set(prev);
        next.add(asset.id);
        return next;
      });

      toast.success('Renewal requested', {
        description: `Logged renewal request for ${asset.assetCode} in the audit trail.`,
      });
    } catch (err) {
      toast.error('Could not request renewal', {
        description:
          err instanceof Error ? err.message : 'Unable to record request.',
      });
    } finally {
      setRequestingId(null);
    }
  };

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
      <table className="table-fixed w-full border-collapse text-left">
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
              className="w-[128px] py-3 px-4 text-xs font-medium text-ink-tertiary"
            >
              Product
            </th>
            <th
              scope="col"
              className="w-[132px] py-3 px-4 text-xs font-medium text-ink-tertiary"
            >
              Partner
            </th>
            <th
              scope="col"
              className="w-[132px] py-3 px-4 text-xs font-medium text-ink-tertiary"
            >
              Status
            </th>
            <th
              scope="col"
              className="w-[100px] py-3 px-4 text-xs font-medium text-ink-tertiary"
            >
              Expiration
            </th>
            <th
              scope="col"
              className="w-[228px] py-3 px-6 text-xs font-medium text-ink-tertiary text-right"
            >
              Action
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line-subtle">
          {sorted.map((asset) => {
            const status = resolveExpiryStatus(asset);
            const alreadyRequested = requestedIds.has(asset.id);

            return (
              <tr
                key={asset.id}
                className="hover:bg-canvas transition-colors duration-100 ease-out"
              >
                <td className="py-3.5 px-6 min-w-0">
                  <div className="text-[13.5px] font-medium text-ink truncate">
                    {asset.title}
                  </div>
                  <div className="text-xs text-ink-tertiary tabular-nums truncate">
                    {asset.assetCode}
                  </div>
                </td>
                <td className="py-3.5 px-4 text-[13px] text-ink-secondary truncate">
                  {PRODUCT_LABELS[asset.product]}
                </td>
                <td className="py-3.5 px-4 text-[13px] text-ink-secondary truncate">
                  {asset.affiliatePartnerName || 'Internal owned'}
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
                <td className="py-3.5 px-6 text-right whitespace-nowrap">
                  <div className="inline-flex items-center justify-end gap-2">
                    <Button
                      variant="outline"
                      size="xs"
                      loading={requestingId === asset.id}
                      disabled={alreadyRequested}
                      onClick={() => void handleRequestRenewal(asset)}
                    >
                      {alreadyRequested ? 'Renewal sent' : 'Request Renewal'}
                    </Button>
                    <Link
                      href={`/assets/${encodeURIComponent(asset.id)}`}
                      className="h-7 px-2 rounded-md text-xs font-medium text-ink-secondary hover:text-ink hover:bg-surface-hover inline-flex items-center gap-1 transition-colors duration-100"
                    >
                      View
                      <ArrowUpRight className="h-3 w-3" />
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
