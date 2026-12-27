'use client';

import * as React from 'react';
import { ChevronDown, ChevronRight, Layers } from 'lucide-react';
import type {
  AssetVersionDTO,
  DeltaDiffResult,
  FindingDTO,
} from '@/lib/domain/types';
import { computeDeltaDiff } from '@/lib/engine/diff';
import { Button, StatusDot, getSeverityDotTone } from '@/components/ui';

interface DeltaDiffViewProps {
  deltaDiff: DeltaDiffResult | null;
  versions: AssetVersionDTO[];
  allFindings?: FindingDTO[];
}

export function DeltaDiffView({
  deltaDiff,
  versions,
  allFindings = [],
}: DeltaDiffViewProps) {
  const sortedVersions = React.useMemo(
    () => [...versions].sort((a, b) => a.versionNumber - b.versionNumber),
    [versions],
  );

  const previousVersion =
    sortedVersions.length >= 2
      ? sortedVersions[sortedVersions.length - 2]
      : null;
  const latestVersion =
    sortedVersions.length >= 1
      ? sortedVersions[sortedVersions.length - 1]
      : null;

  const resolvedDiff = React.useMemo<DeltaDiffResult | null>(() => {
    if (deltaDiff) return deltaDiff;
    if (latestVersion?.deltaSummary) return latestVersion.deltaSummary;
    if (previousVersion && latestVersion && previousVersion.id !== latestVersion.id) {
      return computeDeltaDiff(
        previousVersion.canonicalText,
        latestVersion.canonicalText,
        {
          fromVersionNumber: previousVersion.versionNumber,
          toVersionNumber: latestVersion.versionNumber,
        },
      );
    }
    return null;
  }, [deltaDiff, previousVersion, latestVersion]);

  const [expandedUnchanged, setExpandedUnchanged] = React.useState<Set<number>>(
    () => new Set(),
  );

  const prevResolvedFindings = React.useMemo(() => {
    if (!previousVersion) return [];
    return allFindings.filter(
      (f) =>
        f.assetVersionId === previousVersion.id &&
        (f.status === 'RESOLVED' || f.status === 'DISMISSED'),
    );
  }, [allFindings, previousVersion]);

  const remainingOpenFindings = React.useMemo(() => {
    if (!latestVersion) return [];
    return allFindings.filter(
      (f) => f.assetVersionId === latestVersion.id && f.status === 'OPEN',
    );
  }, [allFindings, latestVersion]);

  if (!resolvedDiff) {
    return (
      <div className="rounded-lg border border-line bg-surface p-8 text-center space-y-2">
        <Layers className="h-5 w-5 text-ink-muted mx-auto" />
        <h3 className="text-[14px] font-semibold text-ink">
          Initial v1 submission
        </h3>
        <p className="text-xs text-ink-tertiary max-w-md mx-auto leading-relaxed">
          There is no previous version to compare yet. Once a revision is saved
          as v2, unchanged paragraphs collapse automatically so you only review
          what changed.
        </p>
      </div>
    );
  }

  const unchangedIndices = resolvedDiff.paragraphs
    .filter((p) => p.status === 'UNCHANGED')
    .map((p) => p.index);

  const allExpanded =
    unchangedIndices.length > 0 &&
    unchangedIndices.every((idx) => expandedUnchanged.has(idx));

  const toggleAllUnchanged = () => {
    if (allExpanded) {
      setExpandedUnchanged(new Set());
    } else {
      setExpandedUnchanged(new Set(unchangedIndices));
    }
  };

  const toggleParagraph = (index: number) => {
    setExpandedUnchanged((prev) => {
      const next = new Set(prev);
      if (next.has(index)) {
        next.delete(index);
      } else {
        next.add(index);
      }
      return next;
    });
  };

  return (
    <div className="space-y-4">
      {/* Delta Summary Strip */}
      <div className="rounded-lg border border-line bg-canvas px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <div className="text-[13px] font-medium text-ink tabular-nums">
            v{resolvedDiff.fromVersionNumber} → v{resolvedDiff.toVersionNumber}{' '}
            · {resolvedDiff.percentUnchanged}% verified unchanged
          </div>
          <p className="text-xs text-ink-tertiary">{resolvedDiff.summary}</p>
        </div>

        {unchangedIndices.length > 0 && (
          <Button variant="outline" size="xs" onClick={toggleAllUnchanged}>
            {allExpanded ? 'Collapse unchanged' : 'Expand all'}
          </Button>
        )}
      </div>

      {/* Auto-Resolved vs Remaining Compliance Flags Comparison */}
      {(prevResolvedFindings.length > 0 || remainingOpenFindings.length > 0) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="rounded-lg border border-line bg-surface p-4 space-y-2">
            <StatusDot
              tone="success"
              emphasis="semantic"
              label={`Auto-resolved (${prevResolvedFindings.length})`}
              className="tabular-nums"
            />
            {prevResolvedFindings.length === 0 ? (
              <p className="text-xs text-ink-tertiary">
                No prior flags resolved between versions.
              </p>
            ) : (
              <ul className="space-y-1.5 text-xs text-ink-secondary">
                {prevResolvedFindings.map((f) => (
                  <li key={f.id} className="leading-snug">
                    {f.title}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-lg border border-line bg-surface p-4 space-y-2">
            <StatusDot
              tone={remainingOpenFindings.length > 0 ? 'warning' : 'success'}
              emphasis="semantic"
              label={
                remainingOpenFindings.length > 0
                  ? `Remaining open (${remainingOpenFindings.length})`
                  : 'No open flags remaining'
              }
              className="tabular-nums"
            />
            {remainingOpenFindings.length === 0 ? (
              <p className="text-xs text-ink-tertiary">
                All compliance checks pass on v{resolvedDiff.toVersionNumber}.
              </p>
            ) : (
              <ul className="space-y-1.5 text-xs text-ink-secondary">
                {remainingOpenFindings.map((f) => (
                  <li
                    key={f.id}
                    className="flex items-start gap-2 leading-snug"
                  >
                    <StatusDot
                      tone={getSeverityDotTone(f.severity)}
                      className="mt-1.5 shrink-0"
                    />
                    <span>{f.title}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* Paragraph Diff Blocks */}
      <div className="space-y-3">
        {resolvedDiff.paragraphs.map((para) => {
          if (para.status === 'UNCHANGED') {
            const isOpen = expandedUnchanged.has(para.index);
            const preview =
              para.currentText.length > 88
                ? `${para.currentText.slice(0, 86)}…`
                : para.currentText;

            return (
              <div
                key={para.index}
                className="rounded-lg border border-line bg-canvas overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => toggleParagraph(para.index)}
                  aria-expanded={isOpen}
                  className="w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-surface-hover transition-colors duration-100 cursor-pointer"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {isOpen ? (
                      <ChevronDown className="h-3.5 w-3.5 text-ink-tertiary shrink-0" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 text-ink-tertiary shrink-0" />
                    )}
                    <StatusDot
                      tone="success"
                      emphasis="semantic"
                      label={`Verified in v${resolvedDiff.fromVersionNumber}`}
                      className="shrink-0 tabular-nums"
                    />
                    {!isOpen && (
                      <span className="text-xs text-ink-tertiary truncate">
                        {preview}
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-ink-tertiary shrink-0 tabular-nums">
                    Paragraph {para.index + 1}
                  </span>
                </button>

                {isOpen && (
                  <div className="px-5 py-3.5 border-t border-line-subtle bg-surface text-[14px] leading-relaxed text-ink-secondary whitespace-pre-wrap">
                    {para.currentText}
                  </div>
                )}
              </div>
            );
          }

          const statusLabel =
            para.status === 'ADDED'
              ? `Added in v${resolvedDiff.toVersionNumber}`
              : para.status === 'REMOVED'
                ? `Removed from v${resolvedDiff.fromVersionNumber}`
                : `Modified in v${resolvedDiff.toVersionNumber}`;

          const statusTone =
            para.status === 'ADDED'
              ? 'success'
              : para.status === 'REMOVED'
                ? 'danger'
                : 'info';

          return (
            <div
              key={para.index}
              className="rounded-lg border border-line bg-surface overflow-hidden"
            >
              <div className="px-4 py-2.5 border-b border-line-subtle bg-canvas flex items-center justify-between gap-2">
                <StatusDot
                  tone={statusTone}
                  emphasis="semantic"
                  label={statusLabel}
                  className="tabular-nums"
                />
                <span className="text-xs text-ink-tertiary tabular-nums">
                  Paragraph {para.index + 1}
                </span>
              </div>

              <div className="p-5 text-[14.5px] leading-[1.7] text-ink whitespace-pre-wrap break-words tabular-nums">
                {para.wordChanges.map((chunk, cIdx) => {
                  if (chunk.added) {
                    return (
                      <ins
                        key={cIdx}
                        className="no-underline bg-success-bg text-success-text font-medium px-0.5 rounded-[3px] border-b border-success"
                      >
                        {chunk.value}
                      </ins>
                    );
                  }
                  if (chunk.removed) {
                    return (
                      <del
                        key={cIdx}
                        className="bg-danger-bg text-danger-text line-through decoration-danger px-0.5 rounded-[3px] mr-0.5"
                      >
                        {chunk.value}
                      </del>
                    );
                  }
                  return (
                    <React.Fragment key={cIdx}>{chunk.value}</React.Fragment>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
