'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Archive,
  BookMarked,
  Check,
  Copy,
  ExternalLink,
  FileCheck2,
  History,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import {
  AUDIT_EVENT_TYPE_LABELS,
  CLEARPATH_ENTITY,
  ENGINE_MODE_LABELS,
} from '@/lib/domain/enums';
import type {
  AssetDetailDTO,
  AssetVersionDTO,
  PrecedentMatchDTO,
} from '@/lib/domain/types';
import {
  cn,
  formatApr,
  formatAprRange,
  formatCurrency,
  formatDateShort,
  formatRelativeTime,
  shortHash,
} from '@/lib/utils';
import { Badge, ChannelBadge, ProductBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';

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
  const { toast } = useToast();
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
      toast({
        title: 'SHA-256 fingerprint copied',
        description: selectedVersion.contentSha256,
        variant: 'info',
        durationMs: 2200,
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
    <div className="space-y-4">
      {/* 1. Compliance Precedent Memory */}
      <section className="rounded-lg border border-[#E2E8F0] bg-white overflow-hidden">
        <div className="px-3.5 py-2.5 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <BookMarked className="h-3.5 w-3.5 text-[#059669]" />
            <h3 className="text-xs font-semibold text-[#0F172A]">
              Compliance Precedent Memory ({precedents.length})
            </h3>
          </div>
          <Badge tone="emerald" size="xs">
            Approved ClearPath Copy
          </Badge>
        </div>

        <div className="p-3.5 space-y-2.5">
          {precedents.length === 0 ? (
            <div className="text-center py-4 text-xs text-[#64748B]">
              No matching previously approved ClearPath precedents found for
              this product and claim profile yet.
            </div>
          ) : (
            precedents.map((prec) => (
              <div
                key={prec.assetId}
                className="rounded-md border border-[#E2E8F0] bg-[#FAFAFA] p-3 space-y-2 hover:border-[#CBD5E1] transition-colors"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Link
                        href={`/assets/${encodeURIComponent(prec.assetId)}`}
                        className="font-mono text-[11px] font-semibold text-[#2563EB] hover:underline"
                      >
                        {prec.assetCode}
                      </Link>
                      <span className="text-xs font-semibold text-[#0F172A] truncate">
                        {prec.title}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <ProductBadge product={prec.product} size="xs" />
                      <ChannelBadge channel={prec.channel} size="xs" />
                      <span className="text-[11px] text-[#64748B]">
                        Approved {formatDateShort(prec.approvedAt)}
                        {prec.approvedBy ? ` by ${prec.approvedBy}` : ''}
                      </span>
                    </div>
                  </div>
                  <Badge tone="emerald" size="xs" mono>
                    {Math.round(
                      prec.similarityScore <= 1
                        ? prec.similarityScore * 100
                        : prec.similarityScore,
                    )}
                    % match
                  </Badge>
                </div>

                <div className="rounded bg-white border border-[#E2E8F0] px-2.5 py-2 text-xs text-[#334155] leading-relaxed whitespace-pre-wrap">
                  &ldquo;{prec.approvedExcerpt}&rdquo;
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <div className="flex flex-wrap items-center gap-1">
                    {prec.matchedRulesOrTopics.slice(0, 3).map((topic) => (
                      <Badge key={topic} tone="outline" size="xs" mono>
                        {topic}
                      </Badge>
                    ))}
                  </div>

                  {isCurrentVersion && (
                    <Button
                      variant="secondary"
                      size="xs"
                      onClick={() => onReusePrecedent(prec)}
                    >
                      <Sparkles className="h-3 w-3 text-[#059669]" />
                      Reuse Approved Wording
                    </Button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      {/* 2. Immutable Content Hash, Expiry & Examiner Certificate */}
      <section className="rounded-lg border border-[#E2E8F0] bg-white overflow-hidden">
        <div className="px-3.5 py-2.5 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Archive className="h-3.5 w-3.5 text-[#0F172A]" />
            <h3 className="text-xs font-semibold text-[#0F172A]">
              Immutable Evidence &amp; Retention
            </h3>
          </div>
          <Link
            href={`/audit/certificate?assetId=${encodeURIComponent(asset.id)}`}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] hover:text-[#1D4ED8] hover:underline"
          >
            <FileCheck2 className="h-3.5 w-3.5" />
            Open Examiner Certificate
            <ExternalLink className="h-3 w-3" />
          </Link>
        </div>

        <div className="p-3.5 space-y-3 text-xs">
          <div>
            <div className="flex items-center justify-between mb-1">
              <span className="text-[11px] font-medium text-[#64748B]">
                Version v{selectedVersion.versionNumber} Immutable SHA-256
              </span>
              <button
                type="button"
                onClick={() => void handleCopySha()}
                className="inline-flex items-center gap-1 text-[11px] text-[#475569] hover:text-[#0F172A] cursor-pointer"
              >
                {copiedHash ? (
                  <>
                    <Check className="h-3 w-3 text-[#059669]" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    Copy
                  </>
                )}
              </button>
            </div>
            <div className="px-2.5 py-1.5 rounded bg-[#F8FAFC] border border-[#E2E8F0] font-mono text-[11px] text-[#0F172A] break-all tabular-nums">
              {selectedVersion.contentSha256}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="p-2.5 rounded border border-[#E2E8F0] bg-[#FAFAFA]">
              <div className="text-[10.5px] uppercase tracking-wider text-[#64748B]">
                Engine Mode
              </div>
              <div className="mt-0.5 font-medium text-[#0F172A]">
                {ENGINE_MODE_LABELS[selectedVersion.engineMode]}
              </div>
            </div>
            <div className="p-2.5 rounded border border-[#E2E8F0] bg-[#FAFAFA]">
              <div className="text-[10.5px] uppercase tracking-wider text-[#64748B]">
                Approval / Offer Expiry
              </div>
              <div className="mt-0.5 font-mono font-medium text-[#0F172A] tabular-nums">
                {formatDateShort(asset.expiresAt)}
              </div>
            </div>
          </div>

          <div className="px-2.5 py-2 rounded bg-[#F8FAFC] border border-[#E2E8F0] text-[11px] text-[#475569]">
            <div className="font-semibold text-[#0F172A]">
              25-Month Unified Non-Bank Retention Floor
            </div>
            <div className="font-mono text-[10.5px] text-[#64748B] mt-0.5">
              {CLEARPATH_ENTITY.retentionCitation}
            </div>
          </div>
        </div>
      </section>

      {/* 3. Live Rate Card Snapshot vs Current Source of Truth */}
      {rateCard && (
        <section className="rounded-lg border border-[#E2E8F0] bg-white overflow-hidden">
          <div className="px-3.5 py-2.5 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <TrendingUp className="h-3.5 w-3.5 text-[#0F172A]" />
              <h3 className="text-xs font-semibold text-[#0F172A]">
                Live Rate Card Snapshot ({rateCard.id})
              </h3>
            </div>
            <Badge
              tone={rateVersionDrifted ? 'rose' : 'emerald'}
              size="xs"
              mono
            >
              {rateVersionDrifted
                ? `DRIFTED (v${snapshotRateCard?.version} → v${rateCard.version})`
                : `Synced v${rateCard.version}`}
            </Badge>
          </div>

          <div className="p-3.5 space-y-2.5 text-xs">
            {rateVersionDrifted && (
              <div className="rounded border border-[#FECACA] bg-[#FEF2F2] px-2.5 py-2 flex items-start gap-2 text-[#991B1B]">
                <AlertTriangle className="h-3.5 w-3.5 text-[#DC2626] shrink-0 mt-0.5" />
                <span>
                  ClearPath&apos;s Live Rate Card changed since this version was
                  submitted. Update quoted APR/payment copy and save v
                  {asset.currentVersionNumber + 1}.
                </span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="p-2 rounded bg-[#F8FAFC] border border-[#E2E8F0]">
                <div className="text-[10.5px] text-[#64748B]">Live APR</div>
                <div className="font-mono font-semibold text-[#0F172A] tabular-nums mt-0.5">
                  {formatAprRange(rateCard.minApr, rateCard.maxApr)}
                </div>
              </div>

              <div className="p-2 rounded bg-[#F8FAFC] border border-[#E2E8F0]">
                <div className="text-[10.5px] text-[#64748B]">
                  {rateCard.introApr !== null
                    ? 'Intro Promo'
                    : rateCard.originationFeeMinPct !== null
                      ? 'Origination Fee'
                      : 'Base Interest Rate'}
                </div>
                <div className="font-mono font-semibold text-[#0F172A] tabular-nums mt-0.5">
                  {rateCard.introApr !== null
                    ? `${formatApr(rateCard.introApr)} (${rateCard.introMonths ?? '—'}m)`
                    : rateCard.originationFeeMinPct !== null
                      ? `${rateCard.originationFeeMinPct}%–${rateCard.originationFeeMaxPct}%`
                      : formatApr(rateCard.baseRate)}
                </div>
              </div>

              {rateCard.repMonthlyPayment !== null && (
                <div className="col-span-2 p-2 rounded bg-[#F8FAFC] border border-[#E2E8F0]">
                  <div className="text-[10.5px] text-[#64748B]">
                    Verified Representative Payment Example
                  </div>
                  <div className="text-[#0F172A] mt-0.5 leading-snug">
                    <span className="font-mono font-semibold tabular-nums">
                      {formatCurrency(rateCard.repMonthlyPayment, { decimals: 2 })}/mo
                    </span>{' '}
                    · {rateCard.repExampleText}
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* 4. Asset Audit Trail Preview */}
      {auditEvents.length > 0 && (
        <section className="rounded-lg border border-[#E2E8F0] bg-white overflow-hidden">
          <div className="px-3.5 py-2.5 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <History className="h-3.5 w-3.5 text-[#0F172A]" />
              <h3 className="text-xs font-semibold text-[#0F172A]">
                SHA-256 Asset Audit Trail ({auditEvents.length})
              </h3>
            </div>
            <Link
              href="/analytics"
              className="text-[11px] text-[#2563EB] hover:underline"
            >
              Full Audit Log →
            </Link>
          </div>
          <div className="divide-y divide-[#F1F5F9]">
            {auditEvents.slice(0, 6).map((evt) => (
              <div
                key={evt.id}
                className="px-3.5 py-2 flex items-start justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-medium text-[#0F172A]">
                    {AUDIT_EVENT_TYPE_LABELS[evt.eventType] ?? evt.eventType}
                  </div>
                  <div className="text-[11px] text-[#64748B] truncate">
                    {evt.summary}
                  </div>
                  <div className="text-[10.5px] text-[#94A3B8] mt-0.5">
                    {evt.actorName} · {formatRelativeTime(evt.createdAt)}
                  </div>
                </div>
                <span
                  className={cn(
                    'font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#F8FAFC] border border-[#E2E8F0] text-[#475569] shrink-0 tabular-nums',
                  )}
                  title={`Event hash: ${evt.eventHash}`}
                >
                  #{evt.seqNo} {shortHash(evt.eventHash, 8)}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
