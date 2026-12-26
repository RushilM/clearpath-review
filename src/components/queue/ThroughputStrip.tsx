'use client';

import * as React from 'react';
import { ArrowDownRight, CheckCircle2, Clock, Sparkles, Zap } from 'lucide-react';
import type { AnalyticsDTO } from '@/lib/domain/types';
import { cn, formatHoursCompact, formatPercent } from '@/lib/utils';

interface ThroughputStripProps {
  analytics: AnalyticsDTO | null;
  loading: boolean;
}

export function ThroughputStrip({ analytics, loading }: ThroughputStripProps) {
  if (loading && !analytics) {
    return (
      <div
        aria-label="Loading throughput metrics"
        className="grid grid-cols-2 lg:grid-cols-4 border-b border-[#E2E8F0] bg-[#F8FAFC]"
      >
        {Array.from({ length: 4 }).map((_, idx) => (
          <div
            key={idx}
            className={cn(
              'h-[64px] px-4 flex flex-col justify-center gap-1.5',
              idx > 0 && 'border-l border-[#E2E8F0]',
            )}
          >
            <div className="h-2.5 w-24 rounded bg-[#E2E8F0] animate-pulse" />
            <div className="h-4 w-32 rounded bg-[#E2E8F0] animate-pulse" />
          </div>
        ))}
      </div>
    );
  }

  const kpis = analytics?.kpis;
  const baseline = analytics?.legacyBaseline;

  const medianTat = kpis ? formatHoursCompact(kpis.medianTatHours) : '—';
  const baselineHours = baseline?.medianTatHours ?? 72;
  const tatDrop =
    kpis && Number.isFinite(kpis.tatImprovementPct)
      ? Math.round(kpis.tatImprovementPct)
      : null;

  const slaAttainment = kpis ? formatPercent(kpis.slaAttainmentPct, 1) : '—';
  const firstPass = kpis ? formatPercent(kpis.firstPassApprovalPct, 1) : '—';
  const tier0Pct = kpis ? formatPercent(kpis.tier0FastTrackPct, 1) : '—';

  const slaHealthy = (kpis?.slaAttainmentPct ?? 0) >= 90;

  return (
    <section
      aria-label="Live compliance throughput strip"
      className="grid grid-cols-2 lg:grid-cols-4 border-b border-[#E2E8F0] bg-[#F8FAFC]"
    >
      {/* KPI 1: Median TAT vs 72h Excel Baseline */}
      <div className="min-h-[64px] px-4 py-2.5 flex flex-col justify-center border-b lg:border-b-0 border-[#E2E8F0]">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium uppercase tracking-wider text-[#64748B] flex items-center gap-1.5">
            <Clock className="h-3 w-3 text-[#64748B]" aria-hidden="true" />
            Median TAT
          </span>
          <span className="font-mono text-[10.5px] text-[#64748B] tabular-nums">
            vs {baselineHours}h Excel
          </span>
        </div>
        <div className="mt-1 flex items-baseline gap-2">
          <span className="font-mono text-[19px] font-semibold tracking-tight text-[#0F172A] tabular-nums leading-none">
            {medianTat}
          </span>
          {tatDrop !== null && tatDrop > 0 && (
            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-[#ECFDF5] border border-[#A7F3D0] text-[#047857] font-mono text-[10px] font-semibold tabular-nums">
              <ArrowDownRight className="h-2.5 w-2.5" aria-hidden="true" />
              {tatDrop}% faster
            </span>
          )}
        </div>
      </div>

      {/* KPI 2: SLA Attainment % */}
      <div className="min-h-[64px] px-4 py-2.5 flex flex-col justify-center border-l border-b lg:border-b-0 border-[#E2E8F0]">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium uppercase tracking-wider text-[#64748B] flex items-center gap-1.5">
            <CheckCircle2 className="h-3 w-3 text-[#64748B]" aria-hidden="true" />
            SLA Attainment
          </span>
          <span className="font-mono text-[10.5px] text-[#64748B] tabular-nums">
            {kpis ? `${kpis.activeQueueCount} active` : 'Live'}
          </span>
        </div>
        <div className="mt-1 flex items-center gap-2.5">
          <span
            className={cn(
              'font-mono text-[19px] font-semibold tracking-tight tabular-nums leading-none',
              slaHealthy ? 'text-[#047857]' : 'text-[#B45309]',
            )}
          >
            {slaAttainment}
          </span>
          <div className="flex-1 max-w-[96px] h-1.5 rounded-full bg-[#E2E8F0] overflow-hidden">
            <div
              className={cn(
                'h-full rounded-full transition-all',
                slaHealthy ? 'bg-[#059669]' : 'bg-[#D97706]',
              )}
              style={{
                width: `${Math.max(0, Math.min(100, kpis?.slaAttainmentPct ?? 0))}%`,
              }}
            />
          </div>
        </div>
      </div>

      {/* KPI 3: First-Pass Approval % */}
      <div className="min-h-[64px] px-4 py-2.5 flex flex-col justify-center lg:border-l border-[#E2E8F0]">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium uppercase tracking-wider text-[#64748B] flex items-center gap-1.5">
            <Sparkles className="h-3 w-3 text-[#64748B]" aria-hidden="true" />
            First-Pass Approval
          </span>
          <span className="font-mono text-[10.5px] text-[#64748B] tabular-nums">
            {kpis
              ? `${kpis.avgRevisionRounds.toFixed(1)} rev avg`
              : `vs ${baseline?.avgRevisionRounds ?? 3.4} rev`}
          </span>
        </div>
        <div className="mt-1 flex items-baseline gap-2">
          <span className="font-mono text-[19px] font-semibold tracking-tight text-[#0F172A] tabular-nums leading-none">
            {firstPass}
          </span>
          <span className="text-[11px] text-[#64748B] truncate">
            vs {baseline?.avgRevisionRounds ?? 3.4} email rounds
          </span>
        </div>
      </div>

      {/* KPI 4: Tier-0 Fast-Tracked % */}
      <div className="min-h-[64px] px-4 py-2.5 flex flex-col justify-center border-l border-[#E2E8F0]">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium uppercase tracking-wider text-[#64748B] flex items-center gap-1.5">
            <Zap className="h-3 w-3 text-[#059669]" aria-hidden="true" />
            Tier-0 Fast-Tracked
          </span>
          <span className="font-mono text-[10.5px] text-[#047857] tabular-nums">
            Auto-triaged
          </span>
        </div>
        <div className="mt-1 flex items-baseline gap-2">
          <span className="font-mono text-[19px] font-semibold tracking-tight text-[#047857] tabular-nums leading-none">
            {tier0Pct}
          </span>
          <span className="text-[11px] text-[#64748B] truncate">
            Zero-trigger clean passes
          </span>
        </div>
      </div>
    </section>
  );
}
