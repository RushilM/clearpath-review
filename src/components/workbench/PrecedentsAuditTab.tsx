'use client';

import * as React from 'react';
import Link from 'next/link';
import { Check, Copy, ExternalLink, FileCheck2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  AUDIT_EVENT_TYPE_LABELS,
  CHANNEL_LABELS,
  CLEARPATH_ENTITY,
  ENGINE_MODE_LABELS,
  PRODUCT_LABELS,
} from '@/lib/domain/enums';
import type {
  AssetDetailDTO,
  AssetVersionDTO,
  PrecedentMatchDTO,
} from '@/lib/domain/types';
import {
  formatApr,
  formatAprRange,
  formatCurrency,
  formatDateShort,
  formatRelativeTime,
  shortHash,
} from '@/lib/utils';
import { Button, StatusDot } from '@/components/ui';

interface PrecedentsAuditTabProps {
  detail: AssetDetailDTO;
  selectedVersion: AssetVersionDTO;
  isCurrentVersion: boolean;
  onReusePrecedent: (precedent: PrecedentMatchDTO) => void;
}

export function PrecedentsAuditTab({
  detail,
  selectedVersion,
  isCurrentVersion,
  onReusePrecedent,
}: PrecedentsAuditTabProps) {
  const [copiedHash, setCopiedHash] = React.useState(false);
  const copyTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const { asset, precedents, rateCard, auditEvents } = detail;
  const snapshotRateCard = selectedVersion.rateCardSnapshot;

  const rateVersionDrifted = Boolean(
    rateCard &&
      snapshotRateCard &&
      (rateCard.version !== snapshotRateCard.version ||
        rateCard.minApr !== snapshotRateCard.minApr ||
        rateCard.maxApr !== snapshotRateCard.maxApr ||
        rateCard.baseRate !== snapshotRateCard.baseRate),
  );

  const handleCopySha = async () => {
    try {
      await navigator.clipboard.writeText(selectedVersion.contentSha256);
      setCopiedHash(true);
      toast.success('SHA-256 fingerprint copied', {
        description: shortHash(selectedVersion.contentSha256, 20),
      });
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => {
        setCopiedHash(false);
        copyTimerRef.current = null;
      }, 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  return (
    <div className="space-y-5">
      {/* 1. Immutable Content Hash & Examiner Certificate */}
      <section className="rounded-lg border border-line bg-surface overflow-hidden">
        <div className="px-4 py-2.5 border-b border-line-subtle bg-canvas flex items-center justify-between gap-2">
          <h3 className="text-[13px] font-semibold text-ink">
            Record integrity &amp; retention
          </h3>
          <Link
            href={`/audit/certificate?assetId=${encodeURIComponent(asset.id)}`}
            className="inline-flex items-center gap-1 text-xs font-medium text-ink-secondary hover:text-ink"
          >
            <FileCheck2 className="h-3.5 w-3.5" />
            <span>Audit certificate</span>
            <ExternalLink className="h-3 w-3" />
          </Link>
        </div>

        <div className="p-4 space-y-3 text-xs">
          <div>
            <div className="flex items-center justify-between mb-1">
              <span className="text-ink-tertiary tabular-nums">
                Version v{selectedVersion.versionNumber} SHA-256 hash
              </span>
              <button
                type="button"
                onClick={() => void handleCopySha()}
                className="inline-flex items-center gap-1 text-ink-secondary hover:text-ink cursor-pointer"
              >
                {copiedHash ? (
                  <>
                    <Check className="h-3 w-3 text-success" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>
            <div className="px-3 py-2 rounded-md bg-canvas border border-line font-mono text-[11px] text-ink break-all">
              {selectedVersion.contentSha256}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="p-2.5 rounded-md border border-line bg-canvas">
              <div className="text-ink-tertiary">Engine mode</div>
              <div className="mt-0.5 font-medium text-ink">
                {ENGINE_MODE_LABELS[selectedVersion.engineMode]}
              </div>
            </div>
            <div className="p-2.5 rounded-md border border-line bg-canvas">
              <div className="text-ink-tertiary">Offer / approval expiry</div>
              <div className="mt-0.5 font-medium text-ink tabular-nums">
                {formatDateShort(asset.expiresAt)}
              </div>
            </div>
          </div>

          <div className="p-2.5 rounded-md bg-canvas border border-line text-ink-secondary space-y-0.5">
            <div className="font-medium text-ink">
              25-month unified retention floor
            </div>
            <div className="text-[11.5px] text-ink-tertiary tabular-nums">
              {CLEARPATH_ENTITY.retentionCitation}
            </div>
          </div>
        </div>
      </section>

      {/* 2. Live Rate Card Snapshot */}
      {rateCard && (
        <section className="rounded-lg border border-line bg-surface overflow-hidden">
          <div className="px-4 py-2.5 border-b border-line-subtle bg-canvas flex items-center justify-between gap-2">
            <h3 className="text-[13px] font-semibold text-ink">
              Live Rate Card
            </h3>
            <StatusDot
              tone={rateVersionDrifted ? 'danger' : 'success'}
              emphasis="semantic"
              label={
                rateVersionDrifted
                  ? `Drifted (v${snapshotRateCard?.version ?? '?'} → v${rateCard.version})`
                  : `Synced v${rateCard.version}`
              }
              className="tabular-nums"
            />
          </div>

          <div className="p-4 space-y-2.5 text-xs">
            <div className="grid grid-cols-2 gap-2.5">
              <div className="p-2.5 rounded-md bg-canvas border border-line">
                <div className="text-ink-tertiary">Active APR</div>
                <div className="font-medium text-ink tabular-nums mt-0.5">
                  {formatAprRange(rateCard.minApr, rateCard.maxApr)}
                </div>
              </div>
              <div className="p-2.5 rounded-md bg-canvas border border-line">
                <div className="text-ink-tertiary">
                  {rateCard.introApr !== null
                    ? 'Intro promo'
                    : rateCard.originationFeeMinPct !== null
                      ? 'Origination fee'
                      : 'Base interest rate'}
                </div>
                <div className="font-medium text-ink tabular-nums mt-0.5">
                  {rateCard.introApr !== null
                    ? `${formatApr(rateCard.introApr)} (${rateCard.introMonths ?? '—'}m)`
                    : rateCard.originationFeeMinPct !== null
                      ? `${rateCard.originationFeeMinPct}%–${rateCard.originationFeeMaxPct}%`
                      : formatApr(rateCard.baseRate)}
                </div>
              </div>

              {rateCard.repMonthlyPayment !== null && (
                <div className="col-span-2 p-2.5 rounded-md bg-canvas border border-line">
                  <div className="text-ink-tertiary">
                    Representative payment example
                  </div>
                  <div className="text-ink mt-0.5 leading-snug tabular-nums">
                    <span className="font-medium">
                      {formatCurrency(rateCard.repMonthlyPayment, {
                        decimals: 2,
                      })}
                      /mo
                    </span>{' '}
                    · {rateCard.repExampleText}
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* 3. Matching Approved Precedents */}
      <section className="rounded-lg border border-line bg-surface overflow-hidden">
        <div className="px-4 py-2.5 border-b border-line-subtle bg-canvas flex items-center justify-between gap-2">
          <h3 className="text-[13px] font-semibold text-ink tabular-nums">
            Matching precedents ({precedents.length})
          </h3>
          <span className="text-xs text-ink-tertiary">Approved copy</span>
        </div>

        <div className="p-4 space-y-3">
          {precedents.length === 0 ? (
            <p className="text-xs text-ink-tertiary text-center py-2">
              No previously approved precedents match this profile yet.
            </p>
          ) : (
            precedents.map((prec) => (
              <div
                key={prec.assetId}
                className="rounded-md border border-line bg-canvas p-3 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Link
                      href={`/assets/${encodeURIComponent(prec.assetId)}`}
                      className="text-xs font-medium text-ink hover:underline block truncate"
                    >
                      {prec.title}
                    </Link>
                    <div className="text-[11.5px] text-ink-tertiary mt-0.5">
                      {PRODUCT_LABELS[prec.product]} ·{' '}
                      {CHANNEL_LABELS[prec.channel]} · Approved{' '}
                      {formatDateShort(prec.approvedAt)}
                    </div>
                  </div>
                  <span className="text-xs text-ink-tertiary tabular-nums shrink-0">
                    {Math.round(
                      prec.similarityScore <= 1
                        ? prec.similarityScore * 100
                        : prec.similarityScore,
                    )}
                    % match
                  </span>
                </div>

                <p className="rounded bg-surface border border-line-subtle px-2.5 py-2 text-xs text-ink-secondary leading-relaxed">
                  &ldquo;{prec.approvedExcerpt}&rdquo;
                </p>

                {isCurrentVersion && (
                  <div className="flex justify-end">
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={() => onReusePrecedent(prec)}
                    >
                      Reuse approved wording
                    </Button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </section>

      {/* 4. Asset Audit Timeline */}
      {auditEvents.length > 0 && (
        <section className="rounded-lg border border-line bg-surface overflow-hidden">
          <div className="px-4 py-2.5 border-b border-line-subtle bg-canvas flex items-center justify-between gap-2">
            <h3 className="text-[13px] font-semibold text-ink tabular-nums">
              Audit trail ({auditEvents.length})
            </h3>
            <Link
              href="/analytics?tab=audit"
              className="text-xs text-ink-secondary hover:text-ink"
            >
              Full log
            </Link>
          </div>
          <div className="divide-y divide-line-subtle">
            {auditEvents.slice(0, 8).map((evt) => (
              <div
                key={evt.id}
                className="px-4 py-2.5 flex items-start justify-between gap-3 text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="font-medium text-ink">
                    {AUDIT_EVENT_TYPE_LABELS[evt.eventType] ?? evt.eventType}
                  </div>
                  <div className="text-ink-secondary leading-snug">
                    {evt.summary}
                  </div>
                  <div className="text-ink-muted tabular-nums">
                    {evt.actorName} · {formatRelativeTime(evt.createdAt)}
                  </div>
                </div>
                <span
                  className="font-mono text-[11px] text-ink-tertiary shrink-0"
                  title={evt.eventHash}
                >
                  {shortHash(evt.eventHash, 8)}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
