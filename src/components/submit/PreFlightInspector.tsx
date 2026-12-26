'use client';

import * as React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cpu,
  Eye,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wand2,
} from 'lucide-react';
import {
  Channel,
  ENGINE_MODE_LABELS,
  FINDING_SOURCE_LABELS,
  SEVERITY_RANK,
  type Product,
  type Severity,
} from '@/lib/domain/enums';
import type { AnalyzeResultDTO } from '@/lib/domain/types';
import { cn } from '@/lib/utils';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ChannelBadge,
  ProductBadge,
  RiskTierBadge,
  SeverityBadge,
} from '@/components/ui';
import type { ChannelDraftState } from '@/components/submit/presets';

export type PreFlightFinding = AnalyzeResultDTO['findings'][number];

export interface PreFlightInspectorProps {
  analysis: AnalyzeResultDTO | null;
  analyzing: boolean;
  runningDeepAi: boolean;
  analyzeError: string | null;
  canRunDeepAi: boolean;
  llmTooltip: string;
  onRunDeepAi: () => void;
  onApplyFix: (finding: PreFlightFinding) => void;
  product: Product;
  channel: Channel;
  rawContent: string;
  channelDraft: ChannelDraftState;
}

function getScoreBarColor(score: number): string {
  if (score >= 60) return 'bg-[#DC2626]';
  if (score >= 20) return 'bg-[#D97706]';
  if (score > 3) return 'bg-[#2563EB]';
  return 'bg-[#059669]';
}

function getScoreTextColor(score: number): string {
  if (score >= 60) return 'text-[#B91C1C]';
  if (score >= 20) return 'text-[#B45309]';
  if (score > 3) return 'text-[#1D4ED8]';
  return 'text-[#047857]';
}

export function PreFlightInspector({
  analysis,
  analyzing,
  runningDeepAi,
  analyzeError,
  canRunDeepAi,
  llmTooltip,
  onRunDeepAi,
  onApplyFix,
  product,
  channel,
  rawContent,
  channelDraft,
}: PreFlightInspectorProps) {
  const {
    headline,
    description,
    displayUrl,
    emailSubject,
    hasPhysicalAddress,
    hasUnsubscribeLink,
    smsSendHour,
  } = channelDraft;
  const [rightTab, setRightTab] = React.useState<'findings' | 'preview'>(
    'findings',
  );

  const sortedFindings = React.useMemo(() => {
    if (!analysis?.findings) return [];
    return [...analysis.findings].sort(
      (a, b) =>
        SEVERITY_RANK[b.severity as Severity] -
        SEVERITY_RANK[a.severity as Severity],
    );
  }, [analysis]);

  const smsSegments = Math.max(1, Math.ceil(rawContent.length / 160));

  return (
    <div className="xl:col-span-5 xl:sticky xl:top-[68px] space-y-3.5">
      <Card>
        <CardHeader className="py-3">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="h-4 w-4 text-[#0F172A] shrink-0" />
            <div className="min-w-0">
              <CardTitle>Live Pre-Flight Guardrail</CardTitle>
              <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-[#64748B]">
                <span className="font-mono tabular-nums">
                  {analyzing
                    ? 'Scanning...'
                    : analysis?.securityTelemetry?.engineDurationMs !==
                        undefined
                      ? `${analysis.securityTelemetry.engineDurationMs}ms`
                      : '<50ms'}
                </span>
                <span>·</span>
                <span>
                  {analysis
                    ? ENGINE_MODE_LABELS[analysis.engineMode]
                    : 'Deterministic <50ms'}
                </span>
              </div>
            </div>
          </div>

          <Button
            variant="secondary"
            size="xs"
            loading={runningDeepAi}
            disabled={!canRunDeepAi}
            onClick={onRunDeepAi}
            title={llmTooltip}
          >
            <Sparkles className="h-3.5 w-3.5 text-[#2563EB]" />
            Run Deep Hybrid AI Check
          </Button>
        </CardHeader>

        <CardContent className="space-y-4">
          {analyzeError && (
            <div className="p-3 rounded-md bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C] flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{analyzeError}</span>
            </div>
          )}

          {analysis ? (
            <div className="p-3.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-[11px] font-medium uppercase tracking-wider text-[#64748B]">
                    Predicted Routing Tier
                  </div>
                  <div className="mt-1 flex items-center gap-2 flex-wrap">
                    <RiskTierBadge tier={analysis.riskTier} size="md" />
                    <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#64748B] tabular-nums">
                      <Clock className="h-3 w-3" />
                      SLA {analysis.slaTargetHours}h
                    </span>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-[11px] font-medium uppercase tracking-wider text-[#64748B]">
                    Risk Score
                  </div>
                  <div
                    className={cn(
                      'font-mono text-2xl font-bold tabular-nums leading-tight',
                      getScoreTextColor(analysis.riskScore),
                    )}
                  >
                    {analysis.riskScore}
                    <span className="text-xs font-normal text-[#94A3B8]">
                      /100
                    </span>
                  </div>
                </div>
              </div>

              <div className="h-2 w-full rounded-full bg-[#E2E8F0] overflow-hidden">
                <div
                  className={cn(
                    'h-full rounded-full transition-all duration-200',
                    getScoreBarColor(analysis.riskScore),
                  )}
                  style={{
                    width: `${Math.max(4, Math.min(100, analysis.riskScore))}%`,
                  }}
                />
              </div>

              {analysis.riskTier === 'TIER_0_FAST_TRACK' && (
                <div className="flex items-start gap-2 p-2.5 rounded-md bg-[#ECFDF5] border border-[#A7F3D0] text-xs text-[#047857]">
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold">
                      Eligible for Tier-0 Fast-Track!
                    </span>{' '}
                    {analysis.cleanPassBadge ||
                      'Zero open policy violations and aligned with ClearPath live rate card.'}
                  </div>
                </div>
              )}

              {analysis.cleanPassBadge &&
                analysis.riskTier !== 'TIER_0_FAST_TRACK' && (
                  <div className="flex items-center gap-1.5 text-xs text-[#047857]">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    <span>{analysis.cleanPassBadge}</span>
                  </div>
                )}

              {analysis.securityTelemetry?.hasCloaking && (
                <div className="flex items-start gap-2 p-2.5 rounded-md bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]">
                  <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold">
                      Cloaked / Hidden Markup Quarantined:
                    </span>{' '}
                    {analysis.securityTelemetry.hiddenArtifactCount} hidden
                    artifact(s) stripped prior to analysis. Tier-0 Fast-Track
                    locked.
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="p-6 text-center rounded-lg border border-dashed border-[#CBD5E1] text-xs text-[#64748B]">
              Start typing or load a sample preset to run live &lt;50ms
              deterministic compliance checks.
            </div>
          )}

          {/* Findings vs Channel Preview Toggle */}
          <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2">
            <div className="inline-flex items-center bg-[#F1F5F9] p-0.5 rounded-md border border-[#E2E8F0]">
              <button
                type="button"
                onClick={() => setRightTab('findings')}
                className={cn(
                  'px-2.5 py-1 rounded-[5px] text-xs font-medium transition-colors cursor-pointer inline-flex items-center gap-1.5',
                  rightTab === 'findings'
                    ? 'bg-white text-[#0F172A] shadow-xs'
                    : 'text-[#64748B] hover:text-[#0F172A]',
                )}
              >
                <Cpu className="h-3.5 w-3.5" />
                Findings
                <span className="font-mono text-[10.5px] tabular-nums px-1 rounded-full bg-[#E2E8F0]/80 text-[#334155]">
                  {sortedFindings.length}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setRightTab('preview')}
                className={cn(
                  'px-2.5 py-1 rounded-[5px] text-xs font-medium transition-colors cursor-pointer inline-flex items-center gap-1.5',
                  rightTab === 'preview'
                    ? 'bg-white text-[#0F172A] shadow-xs'
                    : 'text-[#64748B] hover:text-[#0F172A]',
                )}
              >
                <Eye className="h-3.5 w-3.5" />
                Channel Preview
              </button>
            </div>

            {analysis?.rateCardUsed && (
              <span className="font-mono text-[10.5px] text-[#64748B] tabular-nums">
                vs {analysis.rateCardUsed.id} v{analysis.rateCardUsed.version}
              </span>
            )}
          </div>

          {rightTab === 'findings' ? (
            <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-0.5">
              {sortedFindings.length === 0 ? (
                <div className="p-5 text-center rounded-lg border border-[#A7F3D0] bg-[#ECFDF5]/60">
                  <CheckCircle2 className="h-5 w-5 text-[#059669] mx-auto mb-1.5" />
                  <div className="text-xs font-semibold text-[#047857]">
                    Zero compliance violations detected
                  </div>
                  <p className="text-[11.5px] text-[#065F46]/80 mt-0.5">
                    Copy passes ClearPath&apos;s active deterministic rulebook
                    and live rate-card checks.
                  </p>
                </div>
              ) : (
                sortedFindings.map((finding, idx) => (
                  <div
                    key={`${finding.ruleId}-${idx}`}
                    className="p-3 rounded-lg border border-[#E2E8F0] bg-white space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <SeverityBadge severity={finding.severity} size="xs" />
                        <Badge tone="slate" size="xs" mono>
                          {finding.ruleId}
                        </Badge>
                        <Badge tone="outline" size="xs">
                          {FINDING_SOURCE_LABELS[finding.source]}
                        </Badge>
                      </div>
                      {finding.suggestedRewrite && (
                        <Button
                          variant="secondary"
                          size="xs"
                          onClick={() => onApplyFix(finding)}
                          className="shrink-0 h-6 px-2 text-[11px]"
                        >
                          <Wand2 className="h-3 w-3 text-[#2563EB]" />
                          Apply Fix
                        </Button>
                      )}
                    </div>

                    <div>
                      <div className="text-xs font-semibold text-[#0F172A]">
                        {finding.title}
                      </div>
                      <div className="font-mono text-[10.5px] text-[#475569] mt-0.5">
                        {finding.statutoryCitation}
                      </div>
                    </div>

                    <p className="text-xs text-[#334155] leading-relaxed">
                      {finding.explanation}
                    </p>

                    {finding.exactQuote && (
                      <div className="px-2.5 py-1.5 rounded bg-[#FEF2F2]/70 border border-[#FECACA] text-[11.5px] text-[#991B1B] font-mono break-words">
                        &ldquo;{finding.exactQuote}&rdquo;
                      </div>
                    )}

                    {finding.quarantinedPayload && (
                      <div className="rounded border border-[#FECACA] bg-[#0F172A] text-[#F8FAFC] p-2.5 space-y-1">
                        <div className="text-[10px] font-mono uppercase tracking-wider text-[#FCA5A5]">
                          Quarantined Hidden Markup (Escaped Plain Text)
                        </div>
                        <pre className="font-mono text-[11px] whitespace-pre-wrap break-all text-[#E2E8F0]">
                          <code>{finding.quarantinedPayload}</code>
                        </pre>
                      </div>
                    )}

                    {finding.suggestedRewrite && (
                      <div className="px-2.5 py-1.5 rounded bg-[#ECFDF5]/70 border border-[#A7F3D0] text-[11.5px] text-[#065F46]">
                        <span className="font-semibold">Suggested fix: </span>
                        {finding.suggestedRewrite}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          ) : (
            <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <ChannelBadge channel={channel} />
                <ProductBadge product={product} />
              </div>

              {channel === Channel.PAID_SEARCH ? (
                <div className="bg-white rounded-md border border-[#E2E8F0] p-3.5 space-y-1">
                  <div className="flex items-center gap-1.5 text-[11px] text-[#475569]">
                    <span className="font-semibold text-[#0F172A]">
                      Sponsored
                    </span>
                    <span>·</span>
                    <span className="truncate">{displayUrl}</span>
                  </div>
                  <div className="text-[15px] font-medium text-[#1D4ED8] leading-snug">
                    {headline.slice(0, 30)}
                    {headline.length > 30 && (
                      <span className="bg-[#FEF2F2] text-[#DC2626] line-through">
                        {headline.slice(30)}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-[#334155] leading-relaxed">
                    {description.slice(0, 90)}
                    {description.length > 90 && (
                      <span className="bg-[#FEF2F2] text-[#DC2626] line-through">
                        {description.slice(90)}
                      </span>
                    )}
                  </div>
                </div>
              ) : channel === Channel.SMS ? (
                <div className="max-w-[290px] mx-auto bg-white rounded-2xl border border-[#CBD5E1] p-3 space-y-2">
                  <div className="flex items-center justify-between text-[10.5px] text-[#64748B] font-mono tabular-nums">
                    <span>ClearPath Alerts</span>
                    <span>{String(smsSendHour).padStart(2, '0')}:00 local</span>
                  </div>
                  <div className="rounded-xl bg-[#F1F5F9] px-3 py-2 text-xs text-[#0F172A] leading-relaxed whitespace-pre-wrap">
                    {rawContent || '(Empty SMS)'}
                  </div>
                  <div className="flex items-center justify-between text-[10.5px] font-mono tabular-nums text-[#64748B]">
                    <span>{rawContent.length}/160 chars</span>
                    <span>{smsSegments} segment(s)</span>
                  </div>
                </div>
              ) : channel === Channel.EMAIL ? (
                <div className="bg-white rounded-md border border-[#E2E8F0] overflow-hidden">
                  <div className="px-3 py-2 bg-[#F8FAFC] border-b border-[#E2E8F0] space-y-0.5">
                    <div className="text-[11px] text-[#64748B]">
                      From: ClearPath Financial &lt;offers@clearpathfinancial.com&gt;
                    </div>
                    <div className="text-xs font-semibold text-[#0F172A]">
                      Subject: {emailSubject || '(Missing subject)'}
                    </div>
                  </div>
                  <div className="p-3 text-xs text-[#334155] whitespace-pre-wrap leading-relaxed">
                    {rawContent}
                  </div>
                  <div className="px-3 py-2 border-t border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between text-[10.5px]">
                    <span
                      className={
                        hasPhysicalAddress
                          ? 'text-[#047857]'
                          : 'text-[#DC2626] font-medium'
                      }
                    >
                      {hasPhysicalAddress
                        ? '✓ Postal Address Included'
                        : '✗ Missing Postal Address'}
                    </span>
                    <span
                      className={
                        hasUnsubscribeLink
                          ? 'text-[#047857]'
                          : 'text-[#DC2626] font-medium'
                      }
                    >
                      {hasUnsubscribeLink
                        ? '✓ Unsubscribe Verified'
                        : '✗ Missing Unsubscribe'}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="bg-white rounded-md border border-[#E2E8F0] p-3.5 text-xs text-[#334155] whitespace-pre-wrap leading-relaxed">
                  {rawContent || '(No copy entered)'}
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
