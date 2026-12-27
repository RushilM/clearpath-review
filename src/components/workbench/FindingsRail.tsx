'use client';

import * as React from 'react';
import {
  ChevronDown,
  ChevronRight,
  Plus,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import {
  DISMISS_RATIONALE_LABELS,
  ENGINE_MODE_LABELS,
  SEVERITY_RANK,
  type FindingSource,
} from '@/lib/domain/enums';
import { isDirectCopyReplacement } from '@/lib/domain/rewrite-guard';
import type {
  AnalyzeResultDTO,
  AssetSummaryDTO,
  AssetVersionDTO,
  DisclosureSnippetDTO,
  FindingDTO,
} from '@/lib/domain/types';
import { cn, formatRelativeTime } from '@/lib/utils';
import {
  Button,
  SimpleTooltip,
  StatusDot,
  getSeverityDotTone,
} from '@/components/ui';
import { useWorkspace } from '@/components/shell';

interface FindingsRailProps {
  asset: AssetSummaryDTO;
  version: AssetVersionDTO;
  isCurrentVersion: boolean;
  /** Strictly filtered to selectedVersion.id */
  findings: FindingDTO[];
  disclosures: DisclosureSnippetDTO[];
  activeFindingId: string | null;
  onSelectFinding: (findingId: string) => void;
  onApplySuggestedFix: (finding: FindingDTO) => void;
  onInsertDisclosure: (disclosure: DisclosureSnippetDTO) => void;
  onAddComment: (finding: FindingDTO) => void;
  onRequestDismiss: (finding: FindingDTO) => void;
  liveScanPreview: AnalyzeResultDTO | null;
  onClearLiveScanPreview: () => void;
  isEditingDraft?: boolean;
  variant?: 'compliance' | 'legal';
}

const SOURCE_BADGE_CONFIG: Record<
  FindingSource,
  { label: string; className: string }
> = {
  DETERMINISTIC: {
    label: 'Policy Rule',
    className: 'bg-surface-subtle text-ink-tertiary border-line',
  },
  RATE_CARD_ENGINE: {
    label: 'Rate Card',
    className: 'bg-warning-bg text-warning-text border-warning-border',
  },
  DOM_SANITIZER: {
    label: 'DOM Sanitizer',
    className: 'bg-danger-bg text-danger-text border-danger-border',
  },
  HYBRID_LLM: {
    label: 'AI Semantic',
    className: 'bg-info-bg text-info-text border-info-border',
  },
  CUSTOM_RULE: {
    label: 'Custom Rule',
    className: 'bg-surface-subtle text-ink-secondary border-line',
  },
};

function truncateTitle(title: string, maxLen = 30): string {
  return title.length > maxLen ? `${title.slice(0, maxLen - 1)}…` : title;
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
  onAddComment,
  onRequestDismiss,
  liveScanPreview,
  onClearLiveScanPreview,
  isEditingDraft = false,
  variant = 'compliance',
}: FindingsRailProps) {
  const { actorRole, setPersona } = useWorkspace();
  const [openDisclosurePickerId, setOpenDisclosurePickerId] = React.useState<
    string | null
  >(null);
  const [showResolved, setShowResolved] = React.useState(false);
  const cardRefs = React.useRef<Map<string, HTMLElement>>(new Map());

  const versionScoped = React.useMemo(
    () => findings.filter((f) => f.assetVersionId === version.id),
    [findings, version.id],
  );

  const openFindings = React.useMemo(
    () =>
      versionScoped
        .filter((f) => f.status === 'OPEN')
        .sort((a, b) => {
          const sevDiff = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
          if (sevDiff !== 0) return sevDiff;
          return (
            (a.spanStart ?? Number.MAX_SAFE_INTEGER) -
            (b.spanStart ?? Number.MAX_SAFE_INTEGER)
          );
        }),
    [versionScoped],
  );

  const closedFindings = React.useMemo(
    () => versionScoped.filter((f) => f.status !== 'OPEN'),
    [versionScoped],
  );

  // Surface any unsaved preview findings OR net-new findings returned by Deep AI Re-Scan
  const previewFindingsToDisplay = React.useMemo(() => {
    if (!liveScanPreview?.findings) return [];
    const sorted = [...liveScanPreview.findings].sort(
      (a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity],
    );
    if (isEditingDraft) {
      return sorted;
    }
    const persistedKeys = new Set(
      openFindings.map(
        (f) => `${f.ruleId}:${(f.exactQuote ?? '').trim().toLowerCase()}`,
      ),
    );
    return sorted.filter(
      (f) =>
        !persistedKeys.has(
          `${f.ruleId}:${(f.exactQuote ?? '').trim().toLowerCase()}`,
        ),
    );
  }, [liveScanPreview, isEditingDraft, openFindings]);

  React.useEffect(() => {
    if (!activeFindingId) return;
    const el = cardRefs.current.get(activeFindingId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [activeFindingId]);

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

  const isLegalGatedAsset =
    asset.status === 'ESCALATED_LEGAL' || asset.riskTier === 'TIER_2_LEGAL';

  return (
    <div className="space-y-4">
      {/* Live Deep Re-Scan / Draft Preview Results */}
      {liveScanPreview && (
        <div className="rounded-lg border border-info-border bg-info-bg/40 overflow-hidden">
          <div className="px-4 py-3 flex items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <StatusDot
                tone="info"
                emphasis="semantic"
                label={`${isEditingDraft ? 'Draft preview scan' : 'Deep AI re-scan'} · ${ENGINE_MODE_LABELS[liveScanPreview.engineMode]}`}
              />
              <p className="text-xs text-ink-secondary tabular-nums">
                {liveScanPreview.findings.length} finding
                {liveScanPreview.findings.length === 1 ? '' : 's'} verified in{' '}
                {Math.round(liveScanPreview.securityTelemetry.engineDurationMs)}
                ms · Risk {liveScanPreview.riskScore}/100
              </p>
            </div>
            <button
              type="button"
              onClick={onClearLiveScanPreview}
              className="text-xs font-medium text-ink-tertiary hover:text-ink cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>

          {liveScanPreview.securityTelemetry.degradedFallbackReason && (
            <div className="px-4 pb-3 text-xs text-warning-text">
              Fallback notice:{' '}
              {liveScanPreview.securityTelemetry.degradedFallbackReason}
            </div>
          )}

          {previewFindingsToDisplay.length > 0 && (
            <div className="border-t border-info-border/70 divide-y divide-info-border/50 bg-surface">
              {previewFindingsToDisplay.map((pf, idx) => {
                const badge =
                  SOURCE_BADGE_CONFIG[pf.source] ??
                  SOURCE_BADGE_CONFIG.DETERMINISTIC;
                return (
                  <div
                    key={`${pf.ruleId}-${idx}`}
                    className="px-4 py-3 space-y-1.5 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2 min-w-0">
                        <StatusDot
                          tone={getSeverityDotTone(pf.severity)}
                          className="mt-1.5 shrink-0"
                        />
                        <span className="font-semibold text-ink leading-snug">
                          {pf.title}
                        </span>
                      </div>
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10.5px] font-medium shrink-0',
                          badge.className,
                        )}
                      >
                        {pf.source === 'HYBRID_LLM' && (
                          <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
                        )}
                        {badge.label}
                      </span>
                    </div>
                    <div className="pl-3.5 text-[11px] text-ink-tertiary tabular-nums">
                      {pf.statutoryCitation}
                    </div>
                    {pf.exactQuote && (
                      <div className="ml-3.5 px-2.5 py-1 rounded bg-canvas border border-line text-[11.5px] text-ink italic">
                        &ldquo;{pf.exactQuote}&rdquo;
                      </div>
                    )}
                    <p className="pl-3.5 text-ink-secondary leading-relaxed">
                      {pf.explanation}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Calm All-Passed State when 0 open findings on this version */}
      {openFindings.length === 0 && (
        <div className="rounded-lg border border-success-border bg-success-bg/50 px-5 py-4 space-y-1.5">
          <StatusDot
            tone="success"
            emphasis="semantic"
            label="All compliance checks passed"
          />
          <p className="text-[13px] text-ink-secondary leading-relaxed">
            {asset.cleanPassBadge ||
              `No open compliance issues remain on v${version.versionNumber}. Verified against ClearPath policy and the active Live Rate Card.`}
          </p>
        </div>
      )}

      {/* Open Finding Callout Cards */}
      {openFindings.map((finding) => {
        const isActive = activeFindingId === finding.id;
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
        const requiresLegalOverride =
          (finding.severity === 'CRITICAL' || isLegalGatedAsset) &&
          actorRole !== 'LEGAL_APPROVER';
        const sourceBadge =
          SOURCE_BADGE_CONFIG[finding.source] ??
          SOURCE_BADGE_CONFIG.DETERMINISTIC;
        const canDirectApply = isDirectCopyReplacement(
          finding.suggestedRewrite,
        );

        return (
          <article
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
              'rounded-lg border p-5 space-y-3 transition-colors duration-100 cursor-pointer overflow-hidden min-w-0',
              isActive
                ? 'border-line-strong bg-surface'
                : 'border-line bg-canvas hover:border-line-strong',
            )}
          >
            {/* Stacked Header: Row 1 Dot + Wrapped Title + Source Tag; Row 2 Truncated Citation */}
            <header className="min-w-0">
              <div className="flex items-start justify-between gap-2.5 min-w-0">
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <StatusDot
                    tone={getSeverityDotTone(finding.severity)}
                    className="mt-1.5 shrink-0"
                  />
                  <h3 className="text-[13.5px] font-semibold text-ink leading-snug break-words min-w-0 flex-1">
                    {finding.title}
                  </h3>
                </div>
                <span
                  className={cn(
                    'inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10.5px] font-medium shrink-0 mt-0.5',
                    sourceBadge.className,
                  )}
                >
                  {finding.source === 'HYBRID_LLM' && (
                    <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
                  )}
                  {sourceBadge.label}
                </span>
              </div>
              <div className="pl-4 mt-0.5 min-w-0">
                <SimpleTooltip
                  content={finding.statutoryCitation}
                  align="start"
                >
                  <span className="block text-[11.5px] text-ink-tertiary truncate tabular-nums">
                    {finding.statutoryCitation}
                  </span>
                </SimpleTooltip>
              </div>
            </header>

            {/* Plain-English Explanation */}
            <p className="text-[13px] text-ink-secondary leading-relaxed break-words">
              {finding.explanation}
            </p>

            {/* Quarantined Escaped HTML Payload (only when SecurityPipelineTrace isn't already showing it) */}
            {isCloaking &&
              variant !== 'legal' &&
              !version.securityTelemetry?.hasCloaking && (
                <div className="rounded-md border border-danger-border bg-danger-bg overflow-hidden">
                  <div className="px-3 py-1.5 border-b border-danger-border flex items-center gap-1.5 text-xs font-medium text-danger-text">
                    <ShieldAlert className="h-3.5 w-3.5 text-danger shrink-0" />
                    <span>Quarantined hidden DOM (escaped)</span>
                  </div>
                  <pre className="p-3 text-xs leading-relaxed font-mono text-danger-text whitespace-pre-wrap break-words max-h-44 overflow-y-auto m-0">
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

            {/* Suggested Copy Replacement OR Read-Only Remediation Guidance */}
            {finding.suggestedRewrite && (
              <div className="rounded-md border border-line bg-surface px-3.5 py-2.5 space-y-1">
                <div className="text-xs font-medium text-ink-tertiary">
                  {canDirectApply
                    ? 'Suggested wording'
                    : 'Remediation guidance'}
                </div>
                <p className="text-xs text-ink leading-relaxed whitespace-pre-wrap tabular-nums">
                  {finding.suggestedRewrite}
                </p>
              </div>
            )}

            {/* Calm Action Footer */}
            <footer
              className="flex flex-wrap items-center gap-2 pt-1"
              onClick={(e) => e.stopPropagation()}
            >
              {isCurrentVersion && variant !== 'legal' && canDirectApply && (
                <Button
                  variant="outline"
                  size="xs"
                  onClick={() => onApplySuggestedFix(finding)}
                >
                  Apply suggested wording
                </Button>
              )}

              {isCurrentVersion &&
                variant !== 'legal' &&
                disclosures.length > 0 && (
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
                  >
                    {recommendedDisclosure
                      ? `Insert “${truncateTitle(recommendedDisclosure.title)}”`
                      : pickerOpen
                        ? 'Hide disclosures'
                        : 'Choose disclosure ▾'}
                  </Button>
                )}

              <Button
                variant="ghost"
                size="xs"
                onClick={() => onAddComment(finding)}
              >
                Add comment
              </Button>

              {isCurrentVersion &&
                (requiresLegalOverride ? (
                  <Button
                    variant="ghost"
                    size="xs"
                    className="ml-auto text-ink-secondary hover:text-ink"
                    onClick={() =>
                      setPersona('LEGAL_APPROVER', { stayOnCurrentPage: true })
                    }
                  >
                    Switch to Legal Counsel to override
                  </Button>
                ) : (
                  <Button
                    variant="ghost"
                    size="xs"
                    className="ml-auto text-ink-tertiary hover:text-danger-text"
                    onClick={() => onRequestDismiss(finding)}
                  >
                    Dismiss
                  </Button>
                ))}
            </footer>

            {/* Inline Disclosure Picker */}
            {pickerOpen && candidateDisclosures.length > 0 && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="rounded-md border border-line bg-surface divide-y divide-line-subtle max-h-52 overflow-y-auto"
              >
                <div className="px-3 py-2 text-xs font-medium text-ink-tertiary bg-canvas">
                  Approved disclosures
                </div>
                {candidateDisclosures.map((disc) => (
                  <div
                    key={disc.id}
                    className="p-3 flex items-start justify-between gap-3 hover:bg-surface-hover transition-colors duration-100"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-ink">
                        {disc.title}
                      </div>
                      <p className="text-xs text-ink-tertiary mt-0.5 line-clamp-2">
                        {disc.body}
                      </p>
                    </div>
                    <Button
                      variant="outline"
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
          </article>
        );
      })}

      {/* Quiet Collapsible Disclosure for Resolved / Dismissed Findings on THIS Version */}
      {closedFindings.length > 0 && (
        <div className="rounded-lg border border-line bg-surface overflow-hidden">
          <button
            type="button"
            aria-expanded={showResolved}
            onClick={() => setShowResolved((v) => !v)}
            className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-medium text-ink-secondary hover:text-ink hover:bg-surface-hover transition-colors duration-100 cursor-pointer"
          >
            <span className="tabular-nums">
              Resolved &amp; dismissed on v{version.versionNumber} (
              {closedFindings.length})
            </span>
            {showResolved ? (
              <ChevronDown className="h-3.5 w-3.5 text-ink-tertiary" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-ink-tertiary" />
            )}
          </button>

          {showResolved && (
            <div className="border-t border-line-subtle divide-y divide-line-subtle">
              {closedFindings.map((finding) => (
                <div key={finding.id} className="px-4 py-3 space-y-1 text-xs">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <StatusDot
                        tone={
                          finding.status === 'RESOLVED' ? 'success' : 'neutral'
                        }
                      />
                      <span className="font-medium text-ink truncate">
                        {finding.title}
                      </span>
                    </div>
                    <span className="text-ink-tertiary shrink-0">
                      {finding.status === 'RESOLVED' ? 'Resolved' : 'Dismissed'}
                    </span>
                  </div>
                  {finding.status === 'DISMISSED' && (
                    <p className="text-ink-tertiary pl-3.5 leading-relaxed">
                      {finding.dismissedBy || 'Reviewer'} ·{' '}
                      {finding.dismissRationaleCode
                        ? DISMISS_RATIONALE_LABELS[finding.dismissRationaleCode]
                        : 'Overridden'}
                      {finding.dismissRationaleNote
                        ? ` — “${finding.dismissRationaleNote}”`
                        : ''}
                      {finding.dismissedAt
                        ? ` (${formatRelativeTime(finding.dismissedAt)})`
                        : ''}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
