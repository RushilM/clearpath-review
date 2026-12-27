'use client';

import * as React from 'react';
import { BookOpen, CheckCircle2, Wand2 } from 'lucide-react';
import {
  FindingSource,
  SEVERITY_RANK,
  type Severity,
} from '@/lib/domain/enums';
import { isDirectCopyReplacement } from '@/lib/domain/rewrite-guard';
import type {
  AnalyzeResultDTO,
  DisclosureSnippetDTO,
} from '@/lib/domain/types';
import {
  Button,
  StatusDot,
  getSeverityDotTone,
  type StatusDotTone,
} from '@/components/ui';
import {
  formatRateCardAprSummary,
  toPlainEnglishGuidance,
} from '@/components/marketer/marketer-helpers';

export type PreFlightFinding = AnalyzeResultDTO['findings'][number];

export interface PreFlightInspectorProps {
  analysis: AnalyzeResultDTO | null;
  analyzing: boolean;
  analyzeError: string | null;
  hasContent: boolean;
  disclosures: DisclosureSnippetDTO[];
  onApplyFix: (finding: PreFlightFinding) => void;
  onInsertDisclosure: (snippet: DisclosureSnippetDTO) => void;
}

export function PreFlightInspector({
  analysis,
  analyzing,
  analyzeError,
  hasContent,
  disclosures,
  onApplyFix,
  onInsertDisclosure,
}: PreFlightInspectorProps) {
  const sortedFindings = React.useMemo(() => {
    if (!analysis?.findings) return [];
    return [...analysis.findings].sort(
      (a, b) =>
        SEVERITY_RANK[b.severity as Severity] -
        SEVERITY_RANK[a.severity as Severity],
    );
  }, [analysis]);

  const disclosuresById = React.useMemo(() => {
    const map = new Map<string, DisclosureSnippetDTO>();
    for (const d of disclosures) {
      map.set(d.id, d);
    }
    return map;
  }, [disclosures]);

  const hasCritical = sortedFindings.some((f) => f.severity === 'CRITICAL');

  let headerTone: StatusDotTone = 'neutral';
  let headerLabel = 'Pre-flight checks';

  if (hasContent && analysis) {
    if (sortedFindings.length === 0) {
      headerTone = 'success';
      headerLabel = 'Ready to submit';
    } else {
      headerTone = hasCritical ? 'danger' : 'warning';
      headerLabel = `${sortedFindings.length} ${
        sortedFindings.length === 1 ? 'item' : 'items'
      } to address`;
    }
  }

  return (
    <aside
      aria-label="Pre-flight checks"
      className="lg:sticky lg:top-[72px] w-full"
    >
      <div className="rounded-lg border border-line bg-surface overflow-hidden">
        {/* Calm Header */}
        <div className="px-4 py-3 border-b border-line-subtle flex items-center justify-between gap-2">
          <StatusDot
            tone={headerTone}
            emphasis={
              headerTone === 'success' || headerTone === 'neutral'
                ? 'default'
                : 'semantic'
            }
            label={headerLabel}
            className="text-[13px] font-semibold text-ink tabular-nums"
          />
          {analyzing && (
            <span className="text-[11.5px] text-ink-muted whitespace-nowrap">
              Checking...
            </span>
          )}
        </div>

        {/* Checklist Content */}
        {analyzeError ? (
          <div className="p-4">
            <div className="rounded-md border border-danger-border bg-danger-bg px-3 py-2.5 text-xs text-danger-text leading-relaxed">
              {analyzeError}
            </div>
          </div>
        ) : !hasContent ? (
          <div className="p-5 text-xs text-ink-tertiary leading-relaxed">
            Start writing your campaign copy to check rates, disclosures, and
            channel requirements as you go.
          </div>
        ) : !analysis ? (
          <div className="p-5 space-y-2.5">
            <div className="h-3.5 w-3/4 rounded bg-surface-subtle" />
            <div className="h-3 w-full rounded bg-surface-subtle" />
            <div className="h-3 w-5/6 rounded bg-surface-subtle" />
          </div>
        ) : sortedFindings.length === 0 ? (
          <div className="p-4">
            <div className="rounded-md border border-success-border bg-success-bg p-3.5 flex items-start gap-2.5">
              <CheckCircle2
                className="h-4 w-4 text-success shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div className="space-y-1">
                <div className="text-xs font-semibold text-success-text">
                  Everything looks good
                </div>
                <p className="text-xs text-success-text/90 leading-relaxed">
                  Your draft includes required disclosures and aligns with
                  ClearPath&apos;s current live rates.
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="max-h-[calc(100vh-230px)] overflow-y-auto divide-y divide-line-subtle">
            {sortedFindings.map((finding, idx) => {
              const matchedDisclosure = finding.recommendedDisclosureId
                ? disclosuresById.get(finding.recommendedDisclosureId)
                : undefined;

              const plainTitle =
                toPlainEnglishGuidance(finding.title) || finding.title;
              const plainExplanation = toPlainEnglishGuidance(
                finding.explanation,
              );

              const rewriteDiffersFromDisclosure =
                Boolean(finding.suggestedRewrite) &&
                finding.suggestedRewrite?.trim() !==
                  matchedDisclosure?.body.trim();

              const showApplyFix =
                rewriteDiffersFromDisclosure &&
                isDirectCopyReplacement(finding.suggestedRewrite);

              const coachingTip =
                rewriteDiffersFromDisclosure && !showApplyFix
                  ? toPlainEnglishGuidance(finding.suggestedRewrite)
                  : '';

              return (
                <div
                  key={`${finding.ruleId}-${idx}`}
                  className="p-4 space-y-2.5"
                >
                  <div className="flex items-start gap-2">
                    <StatusDot
                      tone={getSeverityDotTone(finding.severity)}
                      className="mt-1.5 shrink-0"
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="text-[13px] font-medium text-ink leading-snug">
                        {plainTitle}
                      </div>
                      {finding.source === FindingSource.HYBRID_LLM && (
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-info-bg border border-info-border text-[10.5px] font-medium text-info-text">
                          AI Semantic
                        </span>
                      )}
                    </div>
                  </div>

                  {plainExplanation && (
                    <p className="text-xs text-ink-secondary leading-relaxed pl-3.5">
                      {plainExplanation}
                    </p>
                  )}

                  {finding.exactQuote && (
                    <div className="ml-3.5 rounded-md border border-danger-border/70 bg-danger-bg/60 px-2.5 py-1.5 text-xs text-danger-text leading-snug break-words">
                      &ldquo;{finding.exactQuote}&rdquo;
                    </div>
                  )}

                  {coachingTip && (
                    <div className="ml-3.5 rounded-md border border-line-subtle bg-canvas px-2.5 py-1.5 text-xs text-ink-secondary leading-snug break-words">
                      <span className="font-medium text-ink">How to fix: </span>
                      {coachingTip}
                    </div>
                  )}

                  {(matchedDisclosure || showApplyFix) && (
                    <div className="pl-3.5 pt-0.5 flex flex-wrap items-center gap-2">
                      {matchedDisclosure && (
                        <Button
                          variant="outline"
                          size="xs"
                          onClick={() => onInsertDisclosure(matchedDisclosure)}
                        >
                          <BookOpen
                            className="h-3 w-3 text-ink-tertiary"
                            aria-hidden="true"
                          />
                          <span>Insert disclosure</span>
                        </Button>
                      )}

                      {showApplyFix && (
                        <Button
                          variant="outline"
                          size="xs"
                          onClick={() => onApplyFix(finding)}
                        >
                          <Wand2
                            className="h-3 w-3 text-ink-tertiary"
                            aria-hidden="true"
                          />
                          <span>Apply fix</span>
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Quiet Live Rate & Hybrid AI Footer */}
        <div className="px-4 py-2.5 border-t border-line-subtle bg-canvas space-y-1.5 text-xs">
          {analysis?.rateCardUsed && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-ink-tertiary whitespace-nowrap">
                Live rate
              </span>
              <span className="font-medium text-ink tabular-nums text-right truncate">
                {formatRateCardAprSummary(analysis.rateCardUsed)}
              </span>
            </div>
          )}
          <div className="text-[11px] text-ink-tertiary leading-snug">
            Live checks run in &lt;50ms while typing; full Hybrid AI + 20-rule
            policy audit runs on submit.
          </div>
        </div>
      </div>
    </aside>
  );
}
