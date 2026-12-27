'use client';

import * as React from 'react';
import {
  PRODUCT_LABELS,
  RISK_TIER_LABELS,
  RiskTier,
  SEVERITY_LABELS,
} from '@/lib/domain/enums';
import type { AnalyticsDTO } from '@/lib/domain/types';
import {
  formatHoursCompact,
  formatPercent,
  formatRelativeTime,
} from '@/lib/utils';
import { StatusDot, getSeverityDotTone } from '@/components/ui';
import { useWorkspace } from '@/components/shell';

interface ThroughputScorecardProps {
  analytics: AnalyticsDTO | null;
  loading: boolean;
}

const RISK_TIER_SLA_TARGETS: Record<RiskTier, string> = {
  TIER_0_FAST_TRACK: '4h SLA',
  TIER_1_ANALYST: '24h SLA',
  TIER_2_LEGAL: '48h SLA',
};

export function ThroughputScorecard({
  analytics,
  loading,
}: ThroughputScorecardProps) {
  const { workspaceAssets } = useWorkspace();

  const riskTierBreakdown = React.useMemo(() => {
    const tiers: RiskTier[] = [
      RiskTier.TIER_0_FAST_TRACK,
      RiskTier.TIER_1_ANALYST,
      RiskTier.TIER_2_LEGAL,
    ];
    const total = Math.max(1, workspaceAssets.length);
    return tiers.map((tier) => {
      const items = workspaceAssets.filter((a) => a.riskTier === tier);
      const approved = items.filter((a) => a.status === 'APPROVED').length;
      const inProgress = items.filter(
        (a) =>
          a.status === 'IN_REVIEW' ||
          a.status === 'ESCALATED_LEGAL' ||
          a.status === 'STALE_RATE_DRIFT',
      ).length;
      const sharePct =
        workspaceAssets.length > 0 ? (items.length / total) * 100 : 0;

      return {
        tier,
        label: RISK_TIER_LABELS[tier],
        sla: RISK_TIER_SLA_TARGETS[tier],
        count: items.length,
        approved,
        inProgress,
        sharePct,
      };
    });
  }, [workspaceAssets]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-24 rounded-lg border border-line bg-canvas animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="h-60 rounded-lg border border-line bg-canvas animate-pulse" />
          <div className="h-60 rounded-lg border border-line bg-canvas animate-pulse" />
        </div>
      </div>
    );
  }

  if (!analytics) {
    return (
      <div className="rounded-lg border border-line bg-surface py-12 text-center text-xs text-ink-tertiary">
        Throughput metrics are currently unavailable.
      </div>
    );
  }

  const {
    kpis,
    legacyBaseline,
    violationHotspots,
    velocityByChannel,
    velocityByPartner,
  } = analytics;

  const maxChannelAssets = Math.max(
    1,
    ...velocityByChannel.map((item) => item.totalAssets),
  );

  const slaTone =
    kpis.slaAttainmentPct >= 90
      ? 'success'
      : kpis.slaAttainmentPct >= 75
        ? 'warning'
        : 'danger';

  return (
    <div className="space-y-6">
      {/* Flat 4-Metric Hairline Strip */}
      <section
        aria-label="Key throughput metrics"
        className="grid grid-cols-2 lg:grid-cols-4 border border-line rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-line bg-surface"
      >
        {/* Metric 1: Median Turnaround */}
        <div className="p-5 space-y-1.5 min-w-0">
          <div className="text-xs font-medium text-ink-tertiary">
            Median turnaround
          </div>
          <div className="text-2xl font-semibold tracking-[-0.02em] text-ink tabular-nums whitespace-nowrap">
            {formatHoursCompact(kpis.medianTatHours)}
          </div>
          <div className="text-xs text-ink-secondary tabular-nums truncate">
            -{Math.round(kpis.tatImprovementPct)}% vs{' '}
            {legacyBaseline.medianTatHours}h Excel baseline
          </div>
        </div>

        {/* Metric 2: SLA Attainment */}
        <div className="p-5 space-y-1.5 min-w-0">
          <div className="text-xs font-medium text-ink-tertiary">
            SLA attainment
          </div>
          <div className="text-2xl font-semibold tracking-[-0.02em] text-ink tabular-nums whitespace-nowrap">
            {formatPercent(kpis.slaAttainmentPct)}
          </div>
          <div className="pt-0.5">
            <StatusDot
              tone={slaTone}
              label={kpis.slaAttainmentPct >= 90 ? 'On target' : 'Needs focus'}
            />
          </div>
        </div>

        {/* Metric 3: First-Pass Approval */}
        <div className="p-5 space-y-1.5 min-w-0">
          <div className="text-xs font-medium text-ink-tertiary">
            First-pass approval
          </div>
          <div className="text-2xl font-semibold tracking-[-0.02em] text-ink tabular-nums whitespace-nowrap">
            {formatPercent(kpis.firstPassApprovalPct)}
          </div>
          <div className="text-xs text-ink-secondary tabular-nums truncate">
            {kpis.avgRevisionRounds.toFixed(2)} avg revisions vs{' '}
            {legacyBaseline.avgRevisionRounds.toFixed(1)} legacy
          </div>
        </div>

        {/* Metric 4: Tier-0 Fast-Tracked */}
        <div className="p-5 space-y-1.5 min-w-0">
          <div className="text-xs font-medium text-ink-tertiary">
            Tier-0 fast-tracked
          </div>
          <div className="text-2xl font-semibold tracking-[-0.02em] text-ink tabular-nums whitespace-nowrap">
            {formatPercent(kpis.tier0FastTrackPct)}
          </div>
          <div className="text-xs text-ink-secondary tabular-nums truncate">
            {kpis.approvedCount} approved · {kpis.staleDriftCount} stale drift
          </div>
        </div>
      </section>

      {/* Breakdown Tables: By Risk Tier & By Channel */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Risk Tier Breakdown */}
        <section className="rounded-lg border border-line bg-surface overflow-hidden">
          <div className="px-5 py-3.5 border-b border-line flex items-center justify-between gap-2">
            <h2 className="text-[14px] font-semibold text-ink">
              Breakdown by risk tier
            </h2>
            <span className="text-xs text-ink-tertiary tabular-nums">
              {workspaceAssets.length} total assets
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-line bg-canvas text-ink-tertiary">
                  <th scope="col" className="py-2.5 px-5 font-medium">
                    Risk tier
                  </th>
                  <th scope="col" className="py-2.5 px-3 font-medium">
                    Target
                  </th>
                  <th
                    scope="col"
                    className="py-2.5 px-3 font-medium text-right"
                  >
                    Assets
                  </th>
                  <th
                    scope="col"
                    className="py-2.5 px-3 font-medium text-right"
                  >
                    Approved
                  </th>
                  <th
                    scope="col"
                    className="py-2.5 px-5 font-medium text-right"
                  >
                    Share
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-subtle">
                {riskTierBreakdown.map((row) => (
                  <tr key={row.tier} className="hover:bg-canvas">
                    <td className="py-3 px-5 font-medium text-ink whitespace-nowrap">
                      {row.label}
                    </td>
                    <td className="py-3 px-3 text-ink-tertiary tabular-nums whitespace-nowrap">
                      {row.sla}
                    </td>
                    <td className="py-3 px-3 text-right text-ink tabular-nums whitespace-nowrap">
                      {row.count}
                    </td>
                    <td className="py-3 px-3 text-right text-ink-secondary tabular-nums whitespace-nowrap">
                      {row.approved}
                    </td>
                    <td className="py-3 px-5 text-right text-ink-secondary tabular-nums whitespace-nowrap">
                      {formatPercent(row.sharePct, 0)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Channel Breakdown */}
        <section className="rounded-lg border border-line bg-surface overflow-hidden">
          <div className="px-5 py-3.5 border-b border-line flex items-center justify-between gap-2">
            <h2 className="text-[14px] font-semibold text-ink">
              Breakdown by channel
            </h2>
            <span className="text-xs text-ink-tertiary tabular-nums">
              Updated {formatRelativeTime(analytics.computedAt)}
            </span>
          </div>

          {velocityByChannel.length === 0 ? (
            <div className="py-10 text-center text-xs text-ink-tertiary">
              No channel activity recorded yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-line bg-canvas text-ink-tertiary">
                    <th scope="col" className="py-2.5 px-5 font-medium">
                      Channel
                    </th>
                    <th
                      scope="col"
                      className="py-2.5 px-3 font-medium text-right"
                    >
                      Approved
                    </th>
                    <th
                      scope="col"
                      className="py-2.5 px-3 font-medium text-right"
                    >
                      Median TAT
                    </th>
                    <th
                      scope="col"
                      className="py-2.5 px-5 font-medium text-right"
                    >
                      First-pass
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-subtle">
                  {velocityByChannel.map((row) => {
                    const barWidth = Math.max(
                      8,
                      Math.round((row.totalAssets / maxChannelAssets) * 100),
                    );
                    return (
                      <tr key={row.channel} className="hover:bg-canvas">
                        <td className="py-3 px-5">
                          <div className="font-medium text-ink">
                            {row.label}
                          </div>
                          <div className="mt-1.5 h-1 w-28 rounded-full bg-surface-subtle overflow-hidden">
                            <div
                              className="h-full rounded-full bg-primary"
                              style={{ width: `${barWidth}%` }}
                            />
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right text-ink-secondary tabular-nums whitespace-nowrap">
                          {row.approvedAssets}/{row.totalAssets}
                        </td>
                        <td className="py-3 px-3 text-right font-medium text-ink tabular-nums whitespace-nowrap">
                          {formatHoursCompact(row.medianTatHours)}
                        </td>
                        <td className="py-3 px-5 text-right text-ink-secondary tabular-nums whitespace-nowrap">
                          {formatPercent(row.firstPassPct, 0)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* Secondary Tables: Violation Hotspots & Partner Compliance */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Violation Hotspots */}
        <section className="rounded-lg border border-line bg-surface overflow-hidden">
          <div className="px-5 py-3.5 border-b border-line flex items-center justify-between gap-2">
            <h2 className="text-[14px] font-semibold text-ink">
              Top compliance blockers
            </h2>
            <span className="text-xs text-ink-tertiary tabular-nums">
              {violationHotspots.length} rules triggered
            </span>
          </div>

          {violationHotspots.length === 0 ? (
            <div className="py-10 text-center text-xs text-ink-tertiary">
              No policy violations recorded in this workspace.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-line bg-canvas text-ink-tertiary">
                    <th scope="col" className="py-2.5 px-5 font-medium">
                      Rule
                    </th>
                    <th scope="col" className="py-2.5 px-3 font-medium">
                      Product
                    </th>
                    <th scope="col" className="py-2.5 px-3 font-medium">
                      Severity
                    </th>
                    <th
                      scope="col"
                      className="py-2.5 px-5 font-medium text-right"
                    >
                      Hits
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-subtle">
                  {violationHotspots.slice(0, 8).map((item) => (
                    <tr
                      key={`${item.ruleId}-${item.product}`}
                      className="hover:bg-canvas"
                    >
                      <td className="py-3 px-5 max-w-[240px]">
                        <div className="font-medium text-ink truncate">
                          {item.ruleName}
                        </div>
                        <div className="text-[11px] text-ink-tertiary tabular-nums">
                          {item.ruleId}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-ink-secondary whitespace-nowrap">
                        {item.product === 'ALL'
                          ? 'All products'
                          : PRODUCT_LABELS[item.product]}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <StatusDot
                          tone={getSeverityDotTone(item.severity)}
                          label={SEVERITY_LABELS[item.severity]}
                        />
                      </td>
                      <td className="py-3 px-5 text-right font-medium text-ink tabular-nums whitespace-nowrap">
                        {item.count}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Partner Health */}
        <section className="rounded-lg border border-line bg-surface overflow-hidden">
          <div className="px-5 py-3.5 border-b border-line flex items-center justify-between gap-2">
            <h2 className="text-[14px] font-semibold text-ink">
              Affiliate partner health
            </h2>
            <span className="text-xs text-ink-tertiary tabular-nums">
              {velocityByPartner.length} monitored
            </span>
          </div>

          {velocityByPartner.length === 0 ? (
            <div className="py-10 text-center text-xs text-ink-tertiary">
              No affiliate partners tracked yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-line bg-canvas text-ink-tertiary">
                    <th scope="col" className="py-2.5 px-5 font-medium">
                      Partner
                    </th>
                    <th scope="col" className="py-2.5 px-3 font-medium">
                      Status
                    </th>
                    <th
                      scope="col"
                      className="py-2.5 px-3 font-medium text-right"
                    >
                      Open drift
                    </th>
                    <th
                      scope="col"
                      className="py-2.5 px-5 font-medium text-right"
                    >
                      Score
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-subtle">
                  {velocityByPartner.map((partner) => {
                    const tone =
                      partner.complianceScore >= 80
                        ? 'success'
                        : partner.complianceScore >= 50
                          ? 'warning'
                          : 'danger';
                    const statusLabel =
                      partner.openDrifts > 0
                        ? 'Drift active'
                        : partner.complianceScore >= 80
                          ? 'Compliant'
                          : 'At risk';

                    return (
                      <tr key={partner.partnerId} className="hover:bg-canvas">
                        <td className="py-3 px-5 font-medium text-ink">
                          {partner.partnerName}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <StatusDot tone={tone} label={statusLabel} />
                        </td>
                        <td className="py-3 px-3 text-right text-ink-secondary tabular-nums whitespace-nowrap">
                          {partner.openDrifts}
                        </td>
                        <td className="py-3 px-5 text-right font-medium text-ink tabular-nums whitespace-nowrap">
                          {partner.complianceScore}/100
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
