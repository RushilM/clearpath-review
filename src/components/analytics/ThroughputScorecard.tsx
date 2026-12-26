'use client';

import * as React from 'react';
import {
  Activity,
  ArrowDownRight,
  BarChart3,
  CheckCircle2,
  Clock,
  ShieldAlert,
  TrendingUp,
  Zap,
} from 'lucide-react';
import type { AnalyticsDTO } from '@/lib/domain/types';
import {
  cn,
  formatHoursCompact,
  formatPercent,
  formatRelativeTime,
} from '@/lib/utils';
import {
  Badge,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ProductBadge,
  SeverityBadge,
} from '@/components/ui';

interface ThroughputScorecardProps {
  analytics: AnalyticsDTO | null;
  loading: boolean;
}

export function ThroughputScorecard({
  analytics,
  loading,
}: ThroughputScorecardProps) {
  if (loading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {[1, 2, 3, 4].map((k) => (
            <div
              key={k}
              className="h-32 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] animate-pulse"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="h-72 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] animate-pulse" />
          <div className="h-72 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] animate-pulse" />
        </div>
      </div>
    );
  }

  if (!analytics) {
    return (
      <Card>
        <CardContent className="py-12 text-center text-xs text-[#64748B]">
          Throughput analytics are currently unavailable.
        </CardContent>
      </Card>
    );
  }

  const { kpis, legacyBaseline, violationHotspots, velocityByChannel, velocityByPartner } =
    analytics;

  const maxHotspotCount = Math.max(
    1,
    ...violationHotspots.map((item) => item.count),
  );
  const maxChannelAssets = Math.max(
    1,
    ...velocityByChannel.map((item) => item.totalAssets),
  );

  const revDelta = legacyBaseline.avgRevisionRounds - kpis.avgRevisionRounds;

  return (
    <div className="space-y-5">
      {/* 4-Card Balanced Scorecard vs Legacy Excel Baseline */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* Card 1: Median TAT */}
        <Card>
          <CardContent className="p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                Median Turnaround (TAT)
              </span>
              <Clock className="h-4 w-4 text-[#2563EB]" />
            </div>
            <div className="flex items-baseline gap-2">
              <span className="font-mono text-2xl font-bold text-[#0F172A] tabular-nums">
                {formatHoursCompact(kpis.medianTatHours)}
              </span>
              <Badge tone="emerald" size="xs" mono>
                <ArrowDownRight className="h-3 w-3" />-
                {Math.round(kpis.tatImprovementPct)}% vs{' '}
                {legacyBaseline.medianTatHours}h
              </Badge>
            </div>
            <div className="text-[11px] text-[#64748B]">
              Legacy Excel baseline:{' '}
              <span className="font-mono text-[#334155]">
                {legacyBaseline.medianTatHours}h
              </span>{' '}
              median review cycle
            </div>
          </CardContent>
        </Card>

        {/* Card 2: SLA Attainment */}
        <Card>
          <CardContent className="p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                SLA Attainment
              </span>
              <CheckCircle2 className="h-4 w-4 text-[#059669]" />
            </div>
            <div className="flex items-baseline gap-2">
              <span className="font-mono text-2xl font-bold text-[#0F172A] tabular-nums">
                {formatPercent(kpis.slaAttainmentPct)}
              </span>
              <Badge
                tone={
                  kpis.slaAttainmentPct >= 90
                    ? 'emerald'
                    : kpis.slaAttainmentPct >= 75
                      ? 'amber'
                      : 'rose'
                }
                size="xs"
              >
                {kpis.slaAttainmentPct >= 90 ? 'On Target' : 'Monitor'}
              </Badge>
            </div>
            <div className="text-[11px] text-[#64748B] whitespace-nowrap">
              Tier SLAs:{' '}
              <span className="font-mono text-[#334155]">
                4h T0 · 24h T1 · 48h T2
              </span>
            </div>
          </CardContent>
        </Card>

        {/* Card 3: First-Pass Approval & Revision Rounds */}
        <Card>
          <CardContent className="p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                First-Pass Approval
              </span>
              <TrendingUp className="h-4 w-4 text-[#0F172A]" />
            </div>
            <div className="flex items-baseline gap-2">
              <span className="font-mono text-2xl font-bold text-[#0F172A] tabular-nums">
                {formatPercent(kpis.firstPassApprovalPct)}
              </span>
              <Badge tone="blue" size="xs" mono>
                {kpis.avgRevisionRounds.toFixed(2)} avg rev
              </Badge>
            </div>
            <div className="text-[11px] text-[#64748B]">
              {revDelta >= 0 ? (
                <>
                  <span className="font-mono text-[#047857] font-medium">
                    -{revDelta.toFixed(2)} rounds
                  </span>{' '}
                  vs {legacyBaseline.avgRevisionRounds.toFixed(2)} Excel ping-pong
                </>
              ) : (
                <>
                  Baseline: {legacyBaseline.avgRevisionRounds.toFixed(2)}{' '}
                  revisions
                </>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Card 4: Tier-0 Fast-Track % */}
        <Card>
          <CardContent className="p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                Tier-0 Fast-Track Share
              </span>
              <Zap className="h-4 w-4 text-[#059669]" />
            </div>
            <div className="flex items-baseline gap-2">
              <span className="font-mono text-2xl font-bold text-[#0F172A] tabular-nums">
                {formatPercent(kpis.tier0FastTrackPct)}
              </span>
              <Badge tone="emerald" size="xs" mono>
                {kpis.approvedCount} Approved
              </Badge>
            </div>
            <div className="flex items-center gap-2 text-[11px] text-[#64748B] font-mono tabular-nums whitespace-nowrap">
              <span>{kpis.activeQueueCount} in queue</span>
              <span>·</span>
              <span
                className={
                  kpis.staleDriftCount > 0
                    ? 'text-[#DC2626] font-semibold'
                    : undefined
                }
              >
                {kpis.staleDriftCount} stale drift
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* 2 Crisp Horizontal Bar Visualizations (Pure CSS/SVG — Zero Heavy Chart Library) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        {/* Chart 1: Violation Hotspots by Rule & Product */}
        <Card>
          <CardHeader className="py-3">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-[#DC2626]" />
              <div>
                <CardTitle>Violation Hotspots by Rule &amp; Product</CardTitle>
                <p className="text-[11px] text-[#64748B] mt-0.5">
                  Top compliance blockers surfaced across active &amp; historical
                  ClearPath submissions.
                </p>
              </div>
            </div>
            <span className="font-mono text-[10.5px] text-[#64748B] tabular-nums whitespace-nowrap shrink-0">
              Live · {formatRelativeTime(analytics.computedAt)}
            </span>
          </CardHeader>

          <CardContent className="space-y-3">
            {violationHotspots.length === 0 ? (
              <div className="py-8 text-center text-xs text-[#64748B]">
                No policy violations recorded in this workspace.
              </div>
            ) : (
              violationHotspots.slice(0, 8).map((item) => {
                const widthPct = Math.max(
                  8,
                  Math.round((item.count / maxHotspotCount) * 100),
                );
                const barColor =
                  item.severity === 'CRITICAL'
                    ? 'bg-[#DC2626]'
                    : item.severity === 'HIGH'
                      ? 'bg-[#D97706]'
                      : item.severity === 'MEDIUM'
                        ? 'bg-[#2563EB]'
                        : 'bg-[#64748B]';

                return (
                  <div
                    key={`${item.ruleId}-${item.product}`}
                    className="space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-mono font-semibold text-[#0F172A] shrink-0">
                          {item.ruleId}
                        </span>
                        <span className="text-[#334155] truncate">
                          {item.ruleName}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <ProductBadge product={item.product} />
                        <SeverityBadge severity={item.severity} size="xs" />
                        <span className="font-mono font-semibold text-[#0F172A] tabular-nums w-6 text-right">
                          {item.count}
                        </span>
                      </div>
                    </div>
                    <div className="h-2 w-full rounded-full bg-[#F1F5F9] overflow-hidden">
                      <div
                        className={cn(
                          'h-full rounded-full transition-all',
                          barColor,
                        )}
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>

        {/* Chart 2: Throughput Velocity by Channel & Partner */}
        <Card>
          <CardHeader className="py-3">
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-[#2563EB]" />
              <div>
                <CardTitle>
                  Throughput Velocity by Channel &amp; Partner
                </CardTitle>
                <p className="text-[11px] text-[#64748B] mt-0.5">
                  Channel approval speed &amp; first-pass rate alongside
                  third-party partner compliance scores.
                </p>
              </div>
            </div>
          </CardHeader>

          <CardContent className="space-y-5">
            {/* Channel Velocity Bars */}
            <div className="space-y-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] flex items-center justify-between">
                <span>Distribution Channel Velocity</span>
                <span>Median TAT · First-Pass</span>
              </div>
              {velocityByChannel.length === 0 ? (
                <div className="py-4 text-center text-xs text-[#64748B]">
                  No channel throughput data yet.
                </div>
              ) : (
                velocityByChannel.map((row) => {
                  const totalWidthPct = Math.max(
                    8,
                    Math.round((row.totalAssets / maxChannelAssets) * 100),
                  );
                  const approvedRatio =
                    row.totalAssets > 0
                      ? Math.round((row.approvedAssets / row.totalAssets) * 100)
                      : 0;

                  return (
                    <div key={row.channel} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-medium text-[#0F172A]">
                            {row.label}
                          </span>
                          <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
                            {row.approvedAssets}/{row.totalAssets} approved
                          </span>
                        </div>
                        <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums shrink-0">
                          <span className="text-[#0F172A] font-semibold">
                            {formatHoursCompact(row.medianTatHours)}
                          </span>
                          <span className="text-[#CBD5E1]">·</span>
                          <span className="text-[#047857]">
                            {formatPercent(row.firstPassPct, 0)} 1st-pass
                          </span>
                        </div>
                      </div>
                      <div className="h-2 w-full rounded-full bg-[#F1F5F9] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#BFDBFE] relative overflow-hidden"
                          style={{ width: `${totalWidthPct}%` }}
                        >
                          <div
                            className="h-full bg-[#2563EB] rounded-full"
                            style={{ width: `${approvedRatio}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Partner Health Bars */}
            <div className="pt-3 border-t border-[#E2E8F0] space-y-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5">
                  <Activity className="h-3.5 w-3.5" />
                  Affiliate Partner Health Velocity
                </span>
                <span>Score / Open Drifts</span>
              </div>
              {velocityByPartner.length === 0 ? (
                <div className="py-4 text-center text-xs text-[#64748B]">
                  No affiliate partners tracked.
                </div>
              ) : (
                velocityByPartner.map((partner) => {
                  const barColor =
                    partner.complianceScore >= 80
                      ? 'bg-[#059669]'
                      : partner.complianceScore >= 50
                        ? 'bg-[#D97706]'
                        : 'bg-[#DC2626]';
                  return (
                    <div key={partner.partnerId} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-[#0F172A] truncate">
                          {partner.partnerName}
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          {partner.openDrifts > 0 && (
                            <Badge tone="rose" size="xs" mono>
                              {partner.openDrifts} drift
                            </Badge>
                          )}
                          <span className="font-mono text-[11.5px] font-semibold tabular-nums text-[#0F172A] w-12 text-right">
                            {partner.complianceScore}/100
                          </span>
                        </div>
                      </div>
                      <div className="h-2 w-full rounded-full bg-[#F1F5F9] overflow-hidden">
                        <div
                          className={cn('h-full rounded-full', barColor)}
                          style={{
                            width: `${Math.max(4, partner.complianceScore)}%`,
                          }}
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
