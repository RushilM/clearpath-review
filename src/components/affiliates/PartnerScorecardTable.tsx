'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ExternalLink,
  Globe,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  PARTNER_COMP_MODEL_LABELS,
  PARTNER_RISK_RATING_LABELS,
} from '@/lib/domain/enums';
import type { AffiliatePartnerDTO, DriftEventDTO } from '@/lib/domain/types';
import { cn, formatRelativeTime } from '@/lib/utils';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Select,
} from '@/components/ui';

interface PartnerScorecardTableProps {
  partners: AffiliatePartnerDTO[];
  driftEvents: DriftEventDTO[];
  rescanningPartnerId: string | null;
  customUrlScanning: boolean;
  onRescanPartner: (partner: AffiliatePartnerDTO) => Promise<void>;
  onScanCustomUrl: (url: string, partnerId?: string) => Promise<void>;
  onSelectPartnerDrift: (partnerId: string) => void;
  selectedPartnerId: string | null;
}

function getScoreBarColor(score: number): string {
  if (score >= 80) return 'bg-[#059669]';
  if (score >= 50) return 'bg-[#D97706]';
  return 'bg-[#DC2626]';
}

function getScoreTextColor(score: number): string {
  if (score >= 80) return 'text-[#047857]';
  if (score >= 50) return 'text-[#B45309]';
  return 'text-[#B91C1C]';
}

export function PartnerScorecardTable({
  partners,
  driftEvents,
  rescanningPartnerId,
  customUrlScanning,
  onRescanPartner,
  onScanCustomUrl,
  onSelectPartnerDrift,
  selectedPartnerId,
}: PartnerScorecardTableProps) {
  const [showCustomScanner, setShowCustomScanner] = React.useState(false);
  const [customUrl, setCustomUrl] = React.useState(
    '/mock-affiliates/fastloans-review',
  );
  const [customPartnerId, setCustomPartnerId] = React.useState('');

  // Sort "Top Offenders" first: lowest compliance score / cloaking / active drift
  const sortedPartners = React.useMemo(() => {
    return [...partners].sort((a, b) => {
      if (a.hasCloakingFlag !== b.hasCloakingFlag) {
        return a.hasCloakingFlag ? -1 : 1;
      }
      if (a.complianceScore !== b.complianceScore) {
        return a.complianceScore - b.complianceScore;
      }
      return b.activeDriftCount - a.activeDriftCount;
    });
  }, [partners]);

  const getPartnerDriftBadge = (partner: AffiliatePartnerDTO) => {
    const partnerDrifts = driftEvents.filter(
      (d) =>
        d.affiliatePartnerId === partner.id &&
        (d.status === 'OPEN' || d.status === 'REMEDIATION_SENT'),
    );

    if (
      partner.hasCloakingFlag ||
      partnerDrifts.some((d) => d.driftType === 'CLOAKED_MARKUP')
    ) {
      return (
        <Badge tone="rose" size="xs" dot>
          Cloaked Markup
        </Badge>
      );
    }
    if (partner.compModel === 'TIERED_PLACEMENT' && partnerDrifts.length > 0) {
      return (
        <Badge tone="rose" size="xs" dot>
          RESPA Steering
        </Badge>
      );
    }
    if (partnerDrifts.some((d) => d.driftType === 'RATE_CARD_CHANGE')) {
      return (
        <Badge tone="rose" size="xs" dot>
          Stale Rate Drift
        </Badge>
      );
    }
    if (partner.activeDriftCount > 0 || partnerDrifts.length > 0) {
      return (
        <Badge tone="amber" size="xs" dot>
          {Math.max(partner.activeDriftCount, partnerDrifts.length)} Open Drift
        </Badge>
      );
    }
    return (
      <Badge tone="emerald" size="xs" dot>
        Clean
      </Badge>
    );
  };

  const handleCustomSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customUrl.trim()) return;
    await onScanCustomUrl(customUrl.trim(), customPartnerId || undefined);
  };

  return (
    <Card>
      <CardHeader className="py-3">
        <div>
          <CardTitle>Partner Compliance Scorecard (&ldquo;Top Offenders&rdquo;)</CardTitle>
          <p className="text-xs text-[#64748B] mt-0.5">
            Live health scores across ClearPath&apos;s monitored third-party
            publishers. Click <span className="font-medium text-[#0F172A]">Re-Scan URL</span>{' '}
            to crawl live markup and surface hidden disclosures or stale APRs.
          </p>
        </div>
        <Button
          variant="secondary"
          size="xs"
          onClick={() => setShowCustomScanner((prev) => !prev)}
        >
          <Globe className="h-3.5 w-3.5" />
          {showCustomScanner ? 'Hide Custom URL Test' : 'Test Custom URL'}
        </Button>
      </CardHeader>

      {showCustomScanner && (
        <div className="px-4 py-3 bg-[#F8FAFC] border-b border-[#E2E8F0]">
          <form
            onSubmit={handleCustomSubmit}
            className="flex flex-wrap items-center gap-2"
          >
            <div className="flex-1 min-w-[260px]">
              <Input
                value={customUrl}
                onChange={(e) => setCustomUrl(e.target.value)}
                placeholder="/mock-affiliates/fastloans-review or https://example.com/rates"
                className="font-mono text-xs h-8"
                aria-label="Custom affiliate URL to scan"
              />
            </div>
            <div className="w-52">
              <Select
                value={customPartnerId}
                onChange={(e) => setCustomPartnerId(e.target.value)}
                className="h-8 text-xs"
                aria-label="Optional partner context"
              >
                <option value="">Auto-match partner...</option>
                {partners.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </div>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              loading={customUrlScanning}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Scan Live URL
            </Button>
          </form>
          <p className="text-[11px] text-[#64748B] mt-1.5">
            Protected by strict SSRF guard (blocks loopback, RFC1918, link-local
            &amp; cloud metadata IPs like{' '}
            <span className="font-mono">169.254.169.254</span>). Self-hosted{' '}
            <span className="font-mono">/mock-affiliates/*</span> routes render
            locally for 100% deterministic scans.
          </p>
        </div>
      )}

      {sortedPartners.length === 0 ? (
        <CardContent className="py-10 text-center text-xs text-[#64748B]">
          No affiliate partners registered in this workspace.
        </CardContent>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                <th className="py-2.5 px-3">Partner &amp; Monitored URL</th>
                <th className="py-2.5 px-2.5">Type &amp; Comp</th>
                <th className="py-2.5 px-2.5">Score</th>
                <th className="py-2.5 px-2.5">Drift Status</th>
                <th className="py-2.5 px-2.5 whitespace-nowrap">Last Scanned</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9] text-xs">
              {sortedPartners.map((partner) => {
                const isSelected = selectedPartnerId === partner.id;
                const isRescanning = rescanningPartnerId === partner.id;
                return (
                  <tr
                    key={partner.id}
                    onClick={() => onSelectPartnerDrift(partner.id)}
                    className={cn(
                      'transition-colors cursor-pointer',
                      isSelected ? 'bg-[#EFF6FF]/60' : 'hover:bg-[#F8FAFC]',
                    )}
                  >
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-2 min-w-0">
                        {partner.hasCloakingFlag ? (
                          <ShieldAlert className="h-4 w-4 text-[#DC2626] shrink-0" />
                        ) : partner.complianceScore >= 80 ? (
                          <ShieldCheck className="h-4 w-4 text-[#059669] shrink-0" />
                        ) : (
                          <AlertTriangle className="h-4 w-4 text-[#D97706] shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="font-semibold text-[#0F172A] flex items-center gap-1.5 flex-wrap">
                            <span className="whitespace-nowrap">{partner.name}</span>
                            <Badge
                              tone={
                                partner.riskRating === 'CRITICAL'
                                  ? 'rose'
                                  : partner.riskRating === 'HIGH'
                                    ? 'amber'
                                    : partner.riskRating === 'MEDIUM'
                                      ? 'blue'
                                      : 'emerald'
                              }
                              size="xs"
                            >
                              {PARTNER_RISK_RATING_LABELS[partner.riskRating]}
                            </Badge>
                          </div>
                          <div className="font-mono text-[10.5px] text-[#64748B] truncate max-w-[210px]">
                            {partner.monitoredUrl}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="py-2.5 px-2.5">
                      <div className="text-[#0F172A] font-medium whitespace-nowrap">
                        {partner.partnerType}
                      </div>
                      <div className="mt-0.5">
                        <Badge
                          tone={
                            partner.compModel === 'TIERED_PLACEMENT'
                              ? 'amber'
                              : 'neutral'
                          }
                          size="xs"
                        >
                          {PARTNER_COMP_MODEL_LABELS[partner.compModel]}
                        </Badge>
                      </div>
                    </td>

                    <td className="py-2.5 px-2.5 min-w-[110px]">
                      <div className="flex items-center justify-between gap-1.5 mb-1">
                        <span
                          className={cn(
                            'font-mono text-xs font-bold tabular-nums',
                            getScoreTextColor(partner.complianceScore),
                          )}
                        >
                          {partner.complianceScore}/100
                        </span>
                        {partner.activePlacementsCount !== undefined && (
                          <span className="text-[10.5px] text-[#64748B] tabular-nums whitespace-nowrap">
                            {partner.activePlacementsCount} live
                          </span>
                        )}
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-[#E2E8F0] overflow-hidden">
                        <div
                          className={cn(
                            'h-full rounded-full transition-all',
                            getScoreBarColor(partner.complianceScore),
                          )}
                          style={{
                            width: `${Math.max(4, Math.min(100, partner.complianceScore))}%`,
                          }}
                        />
                      </div>
                    </td>

                    <td className="py-2.5 px-2.5 whitespace-nowrap">
                      {getPartnerDriftBadge(partner)}
                    </td>

                    <td className="py-2.5 px-2.5 whitespace-nowrap font-mono text-[11px] text-[#64748B] tabular-nums">
                      {formatRelativeTime(partner.lastScannedAt)}
                    </td>

                    <td
                      className="py-2.5 px-3 text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-1.5 shrink-0">
                        <Button
                          variant="secondary"
                          size="xs"
                          loading={isRescanning}
                          onClick={() => void onRescanPartner(partner)}
                          className="whitespace-nowrap shrink-0"
                        >
                          <RefreshCw className="h-3 w-3 shrink-0" />
                          Re-Scan
                        </Button>
                        <Link
                          href={`/partner/${encodeURIComponent(partner.portalToken)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="h-7 px-2 rounded-md border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] hover:border-[#CBD5E1] text-xs font-medium text-[#2563EB] inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
                          title={`Open scoped external Partner Compliance Portal for ${partner.name}`}
                        >
                          Portal
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </Link>
                      </div>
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
