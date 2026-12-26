'use client';

import * as React from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  GitCompareArrows,
  Layers,
} from 'lucide-react';
import type {
  AssetVersionDTO,
  DeltaDiffResult,
} from '@/lib/domain/types';
import { computeDeltaDiff } from '@/lib/engine/diff';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

interface DeltaDiffViewProps {
  deltaDiff: DeltaDiffResult | null;
  versions: AssetVersionDTO[];
  onViewedDeltaDiff?: () => void;
}

export function DeltaDiffView({
  deltaDiff,
  versions,
  onViewedDeltaDiff,
}: DeltaDiffViewProps) {
  const sortedVersions = React.useMemo(
    () => [...versions].sort((a, b) => a.versionNumber - b.versionNumber),
    [versions],
  );

  const resolvedDiff = React.useMemo<DeltaDiffResult | null>(() => {
    if (deltaDiff) return deltaDiff;
    const latest = sortedVersions[sortedVersions.length - 1];
    if (latest?.deltaSummary) return latest.deltaSummary;
    if (sortedVersions.length >= 2) {
      const previous = sortedVersions[sortedVersions.length - 2];
      return computeDeltaDiff(previous.canonicalText, latest.canonicalText, {
        fromVersionNumber: previous.versionNumber,
        toVersionNumber: latest.versionNumber,
      });
    }
    return null;
  }, [deltaDiff, sortedVersions]);

  const [expandedUnchanged, setExpandedUnchanged] = React.useState<Set<number>>(
    () => new Set(),
  );

  // Mark evaluator walkthrough milestone when viewing Delta Diff on a multi-version asset
  React.useEffect(() => {
    if (resolvedDiff && onViewedDeltaDiff) {
      onViewedDeltaDiff();
    }
  }, [resolvedDiff, onViewedDeltaDiff]);

  if (!resolvedDiff) {
    return (
      <div className="rounded-lg border border-[#E2E8F0] bg-white p-8 text-center space-y-2">
        <Layers className="h-6 w-6 text-[#94A3B8] mx-auto" />
        <h3 className="text-sm font-semibold text-[#0F172A]">
          Initial v1 Submission — No Prior Version to Diff
        </h3>
        <p className="text-xs text-[#64748B] max-w-md mx-auto leading-relaxed">
          Apply a 1-click suggested fix or edit the working draft and save as{' '}
          <span className="font-mono font-medium text-[#0F172A]">v2</span> to
          activate paragraph-level Delta Diff with collapsed{' '}
          <span className="text-[#047857] font-medium">
            Verified in v1 — 0 changes
          </span>{' '}
          blocks.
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
    <div className="space-y-3">
      {/* Delta Summary Strip */}
      <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="blue" size="sm" mono>
            <GitCompareArrows className="h-3 w-3" />
            v{resolvedDiff.fromVersionNumber} → v{resolvedDiff.toVersionNumber}
          </Badge>
          <span className="text-xs font-medium text-[#0F172A]">
            {resolvedDiff.summary}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <Badge tone="emerald" size="xs" mono>
            {resolvedDiff.percentUnchanged}% verified unchanged
          </Badge>
          {unchangedIndices.length > 0 && (
            <Button variant="outline" size="xs" onClick={toggleAllUnchanged}>
              {allExpanded ? 'Collapse Verified' : 'Expand All'}
            </Button>
          )}
        </div>
      </div>

      {/* Paragraph Blocks */}
      <div className="space-y-2.5">
        {resolvedDiff.paragraphs.map((para) => {
          if (para.status === 'UNCHANGED') {
            const isOpen = expandedUnchanged.has(para.index);
            const preview =
              para.currentText.length > 96
                ? `${para.currentText.slice(0, 94)}…`
                : para.currentText;

            return (
              <div
                key={para.index}
                className="rounded-lg border border-[#A7F3D0] bg-[#ECFDF5]/50 overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => toggleParagraph(para.index)}
                  aria-expanded={isOpen}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#ECFDF5] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {isOpen ? (
                      <ChevronDown className="h-3.5 w-3.5 text-[#047857] shrink-0" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 text-[#047857] shrink-0" />
                    )}
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#ECFDF5] border border-[#6EE7B7] text-[#047857] text-[11px] font-semibold shrink-0">
                      <CheckCircle2 className="h-3 w-3" />
                      Verified in v{resolvedDiff.fromVersionNumber} — 0 changes
                    </span>
                    {!isOpen && (
                      <span className="text-xs text-[#475569] truncate">
                        {preview}
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-[10.5px] text-[#047857] shrink-0">
                    P{para.index + 1} · {isOpen ? 'Hide' : 'Inspect'}
                  </span>
                </button>

                {isOpen && (
                  <div className="px-4 py-3 border-t border-[#A7F3D0]/70 bg-white text-[13.5px] leading-relaxed text-[#475569] whitespace-pre-wrap">
                    {para.currentText}
                  </div>
                )}
              </div>
            );
          }

          const badgeTone =
            para.status === 'ADDED'
              ? 'emerald'
              : para.status === 'REMOVED'
                ? 'rose'
                : 'blue';
          const statusLabel =
            para.status === 'ADDED'
              ? `Added in v${resolvedDiff.toVersionNumber}`
              : para.status === 'REMOVED'
                ? `Removed from v${resolvedDiff.fromVersionNumber}`
                : `Modified in v${resolvedDiff.toVersionNumber}`;

          return (
            <div
              key={para.index}
              className={cn(
                'rounded-lg border bg-white overflow-hidden',
                para.status === 'REMOVED'
                  ? 'border-[#FECACA]'
                  : para.status === 'ADDED'
                    ? 'border-[#A7F3D0]'
                    : 'border-[#BFDBFE]',
              )}
            >
              <div className="px-3.5 py-2 border-b border-[#F1F5F9] bg-[#F8FAFC] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[11px] font-semibold text-[#64748B]">
                    Paragraph {para.index + 1}
                  </span>
                  <Badge tone={badgeTone} size="xs">
                    {statusLabel}
                  </Badge>
                </div>
                <span className="text-[11px] text-[#64748B]">
                  Review highlighted word changes only
                </span>
              </div>

              <div className="p-4 text-[14px] leading-[1.75] text-[#0F172A] whitespace-pre-wrap break-words">
                {para.wordChanges.map((chunk, cIdx) => {
                  if (chunk.added) {
                    return (
                      <ins
                        key={cIdx}
                        className="no-underline bg-[#DCFCE7] text-[#065F46] font-medium px-0.5 rounded-[2px] border-b border-[#059669]"
                      >
                        {chunk.value}
                      </ins>
                    );
                  }
                  if (chunk.removed) {
                    return (
                      <del
                        key={cIdx}
                        className="bg-[#FEE2E2] text-[#991B1B] line-through decoration-[#DC2626] px-0.5 rounded-[2px] mr-0.5"
                      >
                        {chunk.value}
                      </del>
                    );
                  }
                  return <React.Fragment key={cIdx}>{chunk.value}</React.Fragment>;
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
