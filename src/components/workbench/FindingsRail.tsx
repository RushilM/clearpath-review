'use client';

import * as React from 'react';
import {
  BookOpen,
  CheckCircle2,
  Cpu,
  Plus,
  Quote,
  Scale,
  ShieldAlert,
  ShieldOff,
  Sparkles,
  Wand2,
} from 'lucide-react';
import {
  DISMISS_RATIONALE_LABELS,
  ENGINE_MODE_LABELS,
  FINDING_SOURCE_LABELS,
  SEVERITY_RANK,
} from '@/lib/domain/enums';
import type {
  AnalyzeResultDTO,
  AssetSummaryDTO,
  AssetVersionDTO,
  DisclosureSnippetDTO,
  FindingDTO,
} from '@/lib/domain/types';
import { cn, formatRelativeTime } from '@/lib/utils';
import { Badge, SeverityBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

interface FindingsRailProps {
  asset: AssetSummaryDTO;
  version: AssetVersionDTO;
  isCurrentVersion: boolean;
  findings: FindingDTO[];
  disclosures: DisclosureSnippetDTO[];
  activeFindingId: string | null;
  onSelectFinding: (findingId: string) => void;
  onApplySuggestedFix: (finding: FindingDTO) => void;
  onInsertDisclosure: (disclosure: DisclosureSnippetDTO) => void;
  onRequestDismiss: (finding: FindingDTO) => void;
  liveScanPreview: AnalyzeResultDTO | null;
  onClearLiveScanPreview: () => void;
}

export function FindingsRail({
  asset,
  version,
  isCurrentVersion,
  findings,
  disclosures,
  activeFindingId,
  onSelectFinding,
  onApplySuggestedFix,
  onInsertDisclosure,
  onRequestDismiss,
  liveScanPreview,
  onClearLiveScanPreview,
}: FindingsRailProps) {
  const [openDisclosurePickerId, setOpenDisclosurePickerId] = React.useState<
    string | null
  >(null);
  const cardRefs = React.useRef<Map<string, HTMLDivElement>>(new Map());

  const sortedFindings = React.useMemo(() => {
    return [...findings].sort((a, b) => {
      const aOpen = a.status === 'OPEN' ? 1 : 0;
      const bOpen = b.status === 'OPEN' ? 1 : 0;
      if (aOpen !== bOpen) return bOpen - aOpen;
      const sevDiff = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
      if (sevDiff !== 0) return sevDiff;
      return (a.spanStart ?? Number.MAX_SAFE_INTEGER) - (b.spanStart ?? Number.MAX_SAFE_INTEGER);
    });
  }, [findings]);

  // Smooth scroll when finding is clicked inside RedlineCanvas
  React.useEffect(() => {
    if (!activeFindingId) return;
    const el = cardRefs.current.get(activeFindingId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [activeFindingId]);

  const openFindings = sortedFindings.filter((f) => f.status === 'OPEN');

  const relevantDisclosuresFor = React.useCallback(
    (finding: FindingDTO): DisclosureSnippetDTO[] => {
      const recommended = finding.recommendedDisclosureId
        ? disclosures.filter((d) => d.id === finding.recommendedDisclosureId)
        : [];
      const matching = disclosures.filter(
        (d) =>
          d.id !== finding.recommendedDisclosureId &&
          (d.product === asset.product || d.product === 'ALL') &&
          (d.channel === asset.channel || d.channel === 'ALL'),
      );
      const rest = disclosures.filter(
        (d) =>
          d.id !== finding.recommendedDisclosureId &&
          !matching.some((m) => m.id === d.id),
      );
      return [...recommended, ...matching, ...rest];
    },
    [disclosures, asset.product, asset.channel],
  );

  return (
    <div className="space-y-3">
      {/* Live Deep Hybrid AI Re-Scan Preview Banner (if run via POST /api/analyze) */}
      {liveScanPreview && (
        <div className="rounded-lg border border-[#BFDBFE] bg-[#EFF6FF]/80 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1E40AF]">
              <Sparkles className="h-3.5 w-3.5 text-[#2563EB]" />
              <span>Live Deep Re-Scan Result</span>
              <Badge tone="blue" size="xs" mono>
                {ENGINE_MODE_LABELS[liveScanPreview.engineMode]}
              </Badge>
            </div>
            <button
              type="button"
              onClick={onClearLiveScanPreview}
              className="text-[11px] text-[#1D4ED8] hover:underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-[#1E3A8A]">
            <span className="font-mono tabular-nums">
              Risk Score: <strong>{liveScanPreview.riskScore}</strong>/100
            </span>
            <span>·</span>
            <span className="font-mono tabular-nums">
              {liveScanPreview.findings.length} finding
              {liveScanPreview.findings.length === 1 ? '' : 's'}
            </span>
            <span>·</span>
            <span className="font-mono tabular-nums">
              {Math.round(liveScanPreview.securityTelemetry.engineDurationMs)}ms
            </span>
            {liveScanPreview.securityTelemetry.llmInvoked && (
              <>
                <span>·</span>
                <Badge tone="emerald" size="xs">
                  Grounded LLM Active
                </Badge>
              </>
            )}
          </div>
          {liveScanPreview.securityTelemetry.degradedFallbackReason && (
            <p className="text-[11px] text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] rounded px-2 py-1">
              Degraded fallback: {liveScanPreview.securityTelemetry.degradedFallbackReason}
            </p>
          )}
          {liveScanPreview.findings.length > 0 && (
            <div className="space-y-1 pt-1 border-t border-[#BFDBFE]/70">
              {liveScanPreview.findings.slice(0, 5).map((item, idx) => (
                <div
                  key={`${item.ruleId}-${idx}`}
                  className="flex items-center justify-between gap-2 text-[11px] text-[#1E3A8A]"
                >
                  <span className="truncate">
                    <span className="font-mono font-semibold">{item.ruleId}</span>{' '}
                    — {item.title}
                  </span>
                  <Badge
                    tone={item.source === 'HYBRID_LLM' ? 'blue' : 'slate'}
                    size="xs"
                  >
                    {FINDING_SOURCE_LABELS[item.source]}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Clean-Pass Empty State (e.g. CP-2026-001 Anti-False-Positive) */}
      {openFindings.length === 0 && (
        <div className="rounded-lg border border-[#A7F3D0] bg-[#ECFDF5]/65 p-4 space-y-2">
          <div className="flex items-center gap-2 text-[#065F46]">
            <CheckCircle2 className="h-4 w-4 text-[#059669] shrink-0" />
            <h3 className="text-[13px] font-semibold">
              Zero Open Compliance Findings on v{version.versionNumber}
            </h3>
          </div>
          <p className="text-xs text-[#047857] leading-relaxed">
            {asset.cleanPassBadge ||
              'All 20 ClearPath statutory rules, channel constraints, and Live Rate Card values verified clean.'}
          </p>
          {isCurrentVersion && disclosures.length > 0 && (
            <div className="pt-1">
              <Button
                variant="outline"
                size="xs"
                onClick={() =>
                  setOpenDisclosurePickerId((cur) =>
                    cur === '__clean__' ? null : '__clean__',
                  )
                }
              >
                <BookOpen className="h-3.5 w-3.5 text-[#059669]" />
                Insert Approved Disclosure
              </Button>
              {openDisclosurePickerId === '__clean__' && (
                <div className="mt-2 rounded-md border border-[#A7F3D0] bg-white divide-y divide-[#F1F5F9] max-h-56 overflow-y-auto">
                  {disclosures.map((d) => (
                    <div
                      key={d.id}
                      className="p-2.5 flex items-start justify-between gap-2 hover:bg-[#F8FAFC]"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-[#0F172A]">
                          {d.title}{' '}
                          <span className="font-mono text-[10px] text-[#64748B]">
                            ({d.id})
                          </span>
                        </div>
                        <p className="text-[11px] text-[#64748B] line-clamp-2 mt-0.5">
                          {d.body}
                        </p>
                      </div>
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={() => {
                          onInsertDisclosure(d);
                          setOpenDisclosurePickerId(null);
                        }}
                      >
                        <Plus className="h-3 w-3" />
                        Insert
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Findings List */}
      {sortedFindings.map((finding) => {
        const isActive = activeFindingId === finding.id;
        const isOpen = finding.status === 'OPEN';
        const isHybridAi = finding.source === 'HYBRID_LLM';
        const isCloaking =
          Boolean(finding.quarantinedPayload) ||
          finding.ruleId === 'SEC-CLOAK-01';
        const pickerOpen = openDisclosurePickerId === finding.id;
        const candidateDisclosures = pickerOpen
          ? relevantDisclosuresFor(finding)
          : [];
        const recommendedDisclosure = finding.recommendedDisclosureId
          ? disclosures.find((d) => d.id === finding.recommendedDisclosureId)
          : null;

        return (
          <div
            key={finding.id}
            ref={(el) => {
              if (el) {
                cardRefs.current.set(finding.id, el);
              } else {
                cardRefs.current.delete(finding.id);
              }
            }}
            onClick={() => onSelectFinding(finding.id)}
            className={cn(
              'rounded-lg border transition-all bg-white overflow-hidden cursor-pointer',
              !isOpen && 'opacity-75 bg-[#F8FAFC]',
              isActive
                ? 'border-[#2563EB] ring-2 ring-[#2563EB]/20 shadow-[0_2px_8px_rgba(37,99,235,0.08)]'
                : finding.severity === 'CRITICAL' && isOpen
                  ? 'border-[#FECACA] hover:border-[#FCA5A5]'
                  : 'border-[#E2E8F0] hover:border-[#CBD5E1]',
            )}
          >
            {/* Card Header */}
            <div className="px-3.5 py-2.5 border-b border-[#F1F5F9] flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <SeverityBadge severity={finding.severity} size="xs" />
                <Badge tone="slate" size="xs" mono>
                  {finding.ruleId}
                </Badge>
                <Badge
                  tone={isHybridAi ? 'blue' : 'outline'}
                  size="xs"
                  title={`Detection source: ${FINDING_SOURCE_LABELS[finding.source]}`}
                >
                  {isHybridAi ? (
                    <Sparkles className="h-2.5 w-2.5" />
                  ) : (
                    <Cpu className="h-2.5 w-2.5" />
                  )}
                  {isHybridAi ? 'Hybrid AI' : FINDING_SOURCE_LABELS[finding.source]}
                </Badge>
              </div>

              {!isOpen && (
                <Badge
                  tone={finding.status === 'RESOLVED' ? 'emerald' : 'neutral'}
                  size="xs"
                >
                  {finding.status}
                </Badge>
              )}
            </div>

            {/* Card Body */}
            <div className="p-3.5 space-y-2.5">
              <div>
                <h4 className="text-[13px] font-semibold text-[#0F172A] leading-snug">
                  {finding.title}
                </h4>
                <p className="mt-1 text-xs text-[#475569] leading-relaxed">
                  {finding.explanation}
                </p>
              </div>

              {/* Verbatim Statutory Citation */}
              <div className="px-2.5 py-1.5 rounded bg-[#F8FAFC] border border-[#E2E8F0] flex items-start gap-1.5 min-w-0">
                <Scale className="h-3.5 w-3.5 text-[#64748B] shrink-0 mt-0.5" />
                <span className="font-mono text-[11px] text-[#334155] leading-snug break-words min-w-0">
                  {finding.statutoryCitation}
                </span>
              </div>

              {/* Exact Quoted Span */}
              {finding.exactQuote && (
                <div className="px-2.5 py-1.5 rounded bg-[#FFFBEB]/60 border border-[#FDE68A]/80 flex items-start gap-1.5">
                  <Quote className="h-3 w-3 text-[#D97706] shrink-0 mt-0.5" />
                  <span className="text-xs text-[#78350F] font-medium break-words">
                    &ldquo;{finding.exactQuote}&rdquo;
                  </span>
                </div>
              )}

              {/* Quarantined Hidden Markup Viewer (STRICTLY ESCAPED PLAIN TEXT) */}
              {isCloaking && (
                <div className="rounded-md border border-[#FECACA] bg-[#FEF2F2] overflow-hidden">
                  <div className="px-2.5 py-1.5 border-b border-[#FECACA] flex items-center gap-1.5 text-[11px] font-semibold text-[#991B1B]">
                    <ShieldAlert className="h-3.5 w-3.5 text-[#DC2626] shrink-0" />
                    <span>
                      Quarantined Hidden / Adversarial Markup (Escaped Plain Text)
                    </span>
                  </div>
                  <pre className="p-2.5 text-[11px] leading-relaxed font-mono text-[#7F1D1D] whitespace-pre-wrap break-words bg-[#FEF2F2]/60 max-h-48 overflow-y-auto">
                    {finding.quarantinedPayload ||
                      version.securityTelemetry?.hiddenArtifacts
                        ?.map(
                          (a) =>
                            `[${a.kind}] (${a.selectorOrLocation}) ${a.snippet}`,
                        )
                        .join('\n') ||
                      'Hidden DOM markup quarantined by sanitizer.'}
                  </pre>
                </div>
              )}

              {/* Suggested Rewrite Preview */}
              {finding.suggestedRewrite && isOpen && (
                <div className="rounded-md border border-[#A7F3D0] bg-[#ECFDF5]/60 px-2.5 py-2 space-y-1">
                  <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#047857]">
                    Suggested Compliant Rewrite
                  </div>
                  <p className="text-xs text-[#065F46] leading-relaxed whitespace-pre-wrap">
                    {finding.suggestedRewrite}
                  </p>
                </div>
              )}

              {/* Dismissed Metadata */}
              {finding.status === 'DISMISSED' && (
                <div className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 text-[11.5px] text-[#475569] space-y-1">
                  <div className="font-medium text-[#0F172A]">
                    Overridden by {finding.dismissedBy || 'Reviewer'} ·{' '}
                    {finding.dismissRationaleCode
                      ? DISMISS_RATIONALE_LABELS[finding.dismissRationaleCode]
                      : 'Dismissed'}
                  </div>
                  {finding.dismissRationaleNote && (
                    <p className="text-[#475569]">
                      &ldquo;{finding.dismissRationaleNote}&rdquo;
                    </p>
                  )}
                  {finding.dismissedAt && (
                    <div className="text-[10.5px] text-[#94A3B8]">
                      {formatRelativeTime(finding.dismissedAt)}
                    </div>
                  )}
                </div>
              )}

              {/* Action Controls (Open findings on current version) */}
              {isOpen && isCurrentVersion && (
                <div
                  className="pt-2 border-t border-[#F1F5F9] flex flex-wrap items-center gap-1.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  {finding.suggestedRewrite && (
                    <Button
                      variant="success"
                      size="xs"
                      onClick={() => onApplySuggestedFix(finding)}
                    >
                      <Wand2 className="h-3 w-3" />
                      Apply Suggested Fix
                    </Button>
                  )}

                  {disclosures.length > 0 && (
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={() => {
                        if (recommendedDisclosure && !pickerOpen) {
                          onInsertDisclosure(recommendedDisclosure);
                        } else {
                          setOpenDisclosurePickerId(
                            pickerOpen ? null : finding.id,
                          );
                        }
                      }}
                      title={
                        recommendedDisclosure
                          ? `Insert recommended snippet: ${recommendedDisclosure.title}`
                          : 'Choose an approved ClearPath disclosure snippet'
                      }
                    >
                      <BookOpen className="h-3 w-3 text-[#2563EB]" />
                      {recommendedDisclosure
                        ? `Insert ${recommendedDisclosure.id}`
                        : 'Insert Approved Disclosure'}
                    </Button>
                  )}

                  {recommendedDisclosure && (
                    <button
                      type="button"
                      onClick={() =>
                        setOpenDisclosurePickerId(
                          pickerOpen ? null : finding.id,
                        )
                      }
                      className="text-[11px] text-[#64748B] hover:text-[#0F172A] px-1 cursor-pointer"
                    >
                      {pickerOpen ? 'Hide list' : 'Other…'}
                    </button>
                  )}

                  <Button
                    variant="ghost"
                    size="xs"
                    className="ml-auto text-[#64748B] hover:text-[#B91C1C]"
                    onClick={() => onRequestDismiss(finding)}
                  >
                    <ShieldOff className="h-3 w-3" />
                    Dismiss / Override
                  </Button>
                </div>
              )}

              {/* Inline Approved Disclosure Picker */}
              {pickerOpen && candidateDisclosures.length > 0 && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="mt-2 rounded-md border border-[#CBD5E1] bg-[#F8FAFC] divide-y divide-[#E2E8F0] max-h-56 overflow-y-auto"
                >
                  <div className="px-2.5 py-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-[#64748B]">
                    Locked Approved Disclosures (Click to inject into draft)
                  </div>
                  {candidateDisclosures.map((disc) => (
                    <div
                      key={disc.id}
                      className="p-2.5 bg-white hover:bg-[#F8FAFC] flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-medium text-[#0F172A]">
                            {disc.title}
                          </span>
                          <Badge tone="outline" size="xs" mono>
                            {disc.id}
                          </Badge>
                          {disc.id === finding.recommendedDisclosureId && (
                            <Badge tone="emerald" size="xs">
                              Recommended
                            </Badge>
                          )}
                        </div>
                        <p className="text-[11px] text-[#64748B] mt-0.5 line-clamp-2">
                          {disc.body}
                        </p>
                      </div>
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={() => {
                          onInsertDisclosure(disc);
                          setOpenDisclosurePickerId(null);
                        }}
                      >
                        <Plus className="h-3 w-3" />
                        Insert
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
