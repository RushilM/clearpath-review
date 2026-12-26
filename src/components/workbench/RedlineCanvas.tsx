'use client';

import * as React from 'react';
import {
  AlertCircle,
  Code2,
  Edit3,
  FileWarning,
  RotateCcw,
  Save,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import {
  ENGINE_MODE_LABELS,
  SEVERITY_RANK,
  type Severity,
} from '@/lib/domain/enums';
import type {
  AnalyzeResultDTO,
  AssetSummaryDTO,
  AssetVersionDTO,
  FindingDTO,
} from '@/lib/domain/types';
import { cn, shortHash } from '@/lib/utils';
import { Badge, SeverityBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/input';

interface RedlineCanvasProps {
  asset: AssetSummaryDTO;
  version: AssetVersionDTO;
  isCurrentVersion: boolean;
  findings: FindingDTO[];
  activeFindingId: string | null;
  onSelectFinding: (findingId: string) => void;
  isEditingDraft: boolean;
  workingDraft: string;
  draftDirty: boolean;
  onStartEditDraft: () => void;
  onWorkingDraftChange: (next: string) => void;
  onDiscardDraft: () => void;
  savingVersion: boolean;
  onSaveNewVersion: () => Promise<void>;
  runningAiScan: boolean;
  onRunDeepAiScan: () => Promise<void>;
  liveScanPreview: AnalyzeResultDTO | null;
}

interface TextSegment {
  text: string;
  start: number;
  end: number;
  finding: FindingDTO | null;
}

const SPAN_SEVERITY_CLASSES: Record<
  Severity,
  { idle: string; active: string }
> = {
  CRITICAL: {
    idle: 'bg-[#FEE2E2]/85 border-b-2 border-[#DC2626] text-[#7F1D1D] hover:bg-[#FECACA]',
    active:
      'bg-[#FECACA] border-b-2 border-[#DC2626] text-[#7F1D1D] ring-2 ring-[#DC2626]/40 rounded-[2px]',
  },
  HIGH: {
    idle: 'bg-[#FEF3C7]/90 border-b-2 border-[#D97706] text-[#78350F] hover:bg-[#FDE68A]',
    active:
      'bg-[#FDE68A] border-b-2 border-[#D97706] text-[#78350F] ring-2 ring-[#D97706]/40 rounded-[2px]',
  },
  MEDIUM: {
    idle: 'bg-[#DBEAFE]/85 border-b-2 border-[#2563EB] text-[#1E3A8A] hover:bg-[#BFDBFE]',
    active:
      'bg-[#BFDBFE] border-b-2 border-[#2563EB] text-[#1E3A8A] ring-2 ring-[#2563EB]/40 rounded-[2px]',
  },
  ADVISORY: {
    idle: 'bg-[#F1F5F9] border-b-2 border-[#64748B] text-[#334155] hover:bg-[#E2E8F0]',
    active:
      'bg-[#E2E8F0] border-b-2 border-[#475569] text-[#0F172A] ring-2 ring-[#64748B]/40 rounded-[2px]',
  },
};

type FindingWithSpan = FindingDTO & { spanStart: number; spanEnd: number };

function buildHighlightedSegments(
  text: string,
  findings: FindingDTO[],
): TextSegment[] {
  const validFindings = findings
    .filter(
      (f): f is FindingWithSpan =>
        f.spanStart !== null &&
        f.spanEnd !== null &&
        f.spanStart >= 0 &&
        f.spanEnd > f.spanStart &&
        f.spanEnd <= text.length,
    )
    .sort((a, b) => {
      // Open findings win over dismissed/resolved; then highest severity; then earliest offset
      const aOpen = a.status === 'OPEN' ? 1 : 0;
      const bOpen = b.status === 'OPEN' ? 1 : 0;
      if (aOpen !== bOpen) return bOpen - aOpen;
      if (a.spanStart !== b.spanStart) return a.spanStart - b.spanStart;
      return SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
    });

  // Resolve overlaps cleanly without losing characters
  const accepted: FindingWithSpan[] = [];
  for (const finding of validFindings) {
    const { spanStart: start, spanEnd: end } = finding;
    const overlaps = accepted.some(
      (other) => start < other.spanEnd && end > other.spanStart,
    );
    if (!overlaps) {
      accepted.push(finding);
    }
  }

  accepted.sort((a, b) => a.spanStart - b.spanStart);

  const segments: TextSegment[] = [];
  let cursor = 0;

  for (const finding of accepted) {
    const { spanStart: start, spanEnd: end } = finding;

    if (start > cursor) {
      segments.push({
        text: text.slice(cursor, start),
        start: cursor,
        end: start,
        finding: null,
      });
    }

    segments.push({
      text: text.slice(start, end),
      start,
      end,
      finding,
    });
    cursor = end;
  }

  if (cursor < text.length) {
    segments.push({
      text: text.slice(cursor),
      start: cursor,
      end: text.length,
      finding: null,
    });
  }

  return segments;
}

export function RedlineCanvas({
  asset,
  version,
  isCurrentVersion,
  findings,
  activeFindingId,
  onSelectFinding,
  isEditingDraft,
  workingDraft,
  draftDirty,
  onStartEditDraft,
  onWorkingDraftChange,
  onDiscardDraft,
  savingVersion,
  onSaveNewVersion,
  runningAiScan,
  onRunDeepAiScan,
  liveScanPreview,
}: RedlineCanvasProps) {
  const [showRawHtml, setShowRawHtml] = React.useState(false);
  const spanRefs = React.useRef<Map<string, HTMLButtonElement>>(new Map());

  const segments = React.useMemo(
    () => buildHighlightedSegments(version.canonicalText, findings),
    [version.canonicalText, findings],
  );

  const documentLevelFindings = React.useMemo(
    () =>
      findings.filter(
        (f) =>
          f.spanStart === null ||
          f.spanEnd === null ||
          f.spanEnd <= f.spanStart ||
          f.spanEnd > version.canonicalText.length,
      ),
    [findings, version.canonicalText.length],
  );

  // Sync scroll when activeFindingId changes from the right inspector
  React.useEffect(() => {
    if (!activeFindingId || isEditingDraft) return;
    const el = spanRefs.current.get(activeFindingId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeFindingId, isEditingDraft]);

  const hasCloaking = Boolean(version.securityTelemetry?.hasCloaking);
  const nextVersionNumber = asset.currentVersionNumber + 1;

  return (
    <div className="space-y-3">
      {/* Canvas Sub-Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC]">
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#64748B]">
          <Badge tone="slate" size="xs" mono>
            v{version.versionNumber}
          </Badge>
          <span className="font-mono tabular-nums">
            sha256:{shortHash(version.contentSha256, 10)}
          </span>
          <span className="text-[#CBD5E1]">·</span>
          <span className="font-mono tabular-nums">
            {(isEditingDraft ? workingDraft : version.canonicalText).length} chars
          </span>
          <span className="text-[#CBD5E1]">·</span>
          <Badge tone="outline" size="xs">
            {ENGINE_MODE_LABELS[liveScanPreview?.engineMode ?? version.engineMode]}
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {version.contentFormat === 'HTML' && !isEditingDraft && (
            <Button
              variant="ghost"
              size="xs"
              onClick={() => setShowRawHtml((v) => !v)}
            >
              <Code2 className="h-3.5 w-3.5" />
              {showRawHtml ? 'Hide Raw HTML' : 'Inspect Escaped HTML'}
            </Button>
          )}

          <Button
            variant="outline"
            size="xs"
            loading={runningAiScan}
            onClick={() => void onRunDeepAiScan()}
            title="Run full Deterministic + Grounded Hybrid AI re-scan via POST /api/analyze"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#2563EB]" />
            Run Deep Hybrid AI Re-Scan
          </Button>

          {isCurrentVersion && !isEditingDraft && (
            <Button variant="secondary" size="xs" onClick={onStartEditDraft}>
              <Edit3 className="h-3.5 w-3.5" />
              Edit Working Draft
            </Button>
          )}
        </div>
      </div>

      {/* Security Cloaking Warning Banner (if DOM sanitizer detected hidden markup) */}
      {hasCloaking && (
        <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 flex items-start gap-2.5">
          <ShieldAlert className="h-4 w-4 text-[#DC2626] shrink-0 mt-0.5" />
          <div className="text-xs text-[#7F1D1D] leading-relaxed">
            <span className="font-semibold">
              Dual-Channel Sanitizer Active ({version.securityTelemetry?.hiddenArtifactCount ?? 1}{' '}
              hidden artifact
              {(version.securityTelemetry?.hiddenArtifactCount ?? 1) === 1
                ? ''
                : 's'}{' '}
              quarantined):
            </span>{' '}
            This canvas renders visible text only. Hidden CSS fine print and
            HTML comments were stripped before LLM invocation and quarantined
            as escaped plain text in the right-rail Inspector.
          </div>
        </div>
      )}

      {/* Working Draft Editor OR Interactive Redline Copy */}
      {isEditingDraft ? (
        <div className="rounded-lg border border-[#BFDBFE] bg-white overflow-hidden shadow-[0_1px_3px_rgba(37,99,235,0.08)]">
          <div className="px-3.5 py-2 bg-[#EFF6FF] border-b border-[#BFDBFE] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-[#1E40AF]">
              <Edit3 className="h-3.5 w-3.5 shrink-0" />
              <span className="font-medium">
                Working Draft → will save as immutable{' '}
                <span className="font-mono font-semibold">v{nextVersionNumber}</span>
              </span>
              {draftDirty && (
                <Badge tone="blue" size="xs">
                  Unsaved changes
                </Badge>
              )}
            </div>
            <span className="text-[11px] text-[#3B82F6]">
              Immutable v{asset.currentVersionNumber} is never modified in place
            </span>
          </div>

          <div className="p-3.5">
            <Textarea
              value={workingDraft}
              onChange={(e) => onWorkingDraftChange(e.target.value)}
              rows={11}
              aria-label="Working draft marketing copy"
              className="font-sans text-[13.5px] leading-relaxed text-[#0F172A] min-h-[240px]"
              placeholder="Edit copy or apply suggested fixes / approved disclosures from the right rail..."
            />
          </div>

          <div className="px-3.5 py-2.5 border-t border-[#E2E8F0] bg-[#F8FAFC] flex flex-wrap items-center justify-between gap-2">
            <Button
              variant="ghost"
              size="xs"
              onClick={onDiscardDraft}
              disabled={savingVersion}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Discard Draft
            </Button>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="xs"
                loading={runningAiScan}
                onClick={() => void onRunDeepAiScan()}
              >
                <Sparkles className="h-3.5 w-3.5 text-[#2563EB]" />
                Preview AI Re-Scan
              </Button>
              <Button
                variant="primary"
                size="sm"
                loading={savingVersion}
                disabled={!workingDraft.trim()}
                onClick={() => void onSaveNewVersion()}
              >
                <Save className="h-3.5 w-3.5" />
                Save as v{nextVersionNumber}
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-lg border border-[#E2E8F0] bg-white overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[#F1F5F9] flex items-center justify-between gap-2 bg-[#FAFAFA]">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              Canonical Copy · Inline Statutory Redline
            </span>
            <span className="text-[11px] text-[#64748B]">
              Click any highlighted span to inspect rule & 1-click fix
            </span>
          </div>

          <div className="p-5 text-[14px] leading-[1.78] text-[#0F172A] whitespace-pre-wrap break-words font-sans">
            {segments.map((seg, idx) => {
              if (!seg.finding) {
                return <React.Fragment key={idx}>{seg.text}</React.Fragment>;
              }

              const f = seg.finding;
              const isActive = activeFindingId === f.id;
              const isDismissed = f.status !== 'OPEN';
              const tone = SPAN_SEVERITY_CLASSES[f.severity];

              return (
                <button
                  key={`${f.id}-${idx}`}
                  ref={(el) => {
                    if (el) {
                      spanRefs.current.set(f.id, el);
                    } else {
                      spanRefs.current.delete(f.id);
                    }
                  }}
                  type="button"
                  onClick={() => onSelectFinding(f.id)}
                  title={`${f.ruleId} (${f.severity}): ${f.title}`}
                  className={cn(
                    'inline text-left px-0.5 py-0 transition-all cursor-pointer align-baseline',
                    isDismissed
                      ? 'bg-[#F1F5F9] border-b border-dashed border-[#94A3B8] text-[#64748B]'
                      : isActive
                        ? tone.active
                        : tone.idle,
                  )}
                >
                  {seg.text}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Document-Level / Missing Disclosure Findings (spanStart === null) */}
      {documentLevelFindings.length > 0 && !isEditingDraft && (
        <div className="rounded-lg border border-[#E2E8F0] bg-white overflow-hidden">
          <div className="px-3.5 py-2 border-b border-[#F1F5F9] bg-[#F8FAFC] flex items-center gap-2">
            <FileWarning className="h-3.5 w-3.5 text-[#D97706]" />
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#475569]">
              Document-Level & Missing Disclosure Flags (
              {documentLevelFindings.length})
            </span>
          </div>
          <div className="divide-y divide-[#F1F5F9]">
            {documentLevelFindings.map((f) => {
              const isActive = activeFindingId === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => onSelectFinding(f.id)}
                  className={cn(
                    'w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer',
                    isActive
                      ? 'bg-[#EFF6FF]/70 ring-1 ring-inset ring-[#2563EB]/40'
                      : 'hover:bg-[#F8FAFC]',
                  )}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <SeverityBadge severity={f.severity} size="xs" />
                    <span className="font-mono text-[11px] font-semibold text-[#334155] shrink-0">
                      {f.ruleId}
                    </span>
                    <span className="text-xs text-[#0F172A] truncate">
                      {f.title}
                    </span>
                  </div>
                  <Badge tone="outline" size="xs" mono>
                    {f.status}
                  </Badge>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Optional Raw Escaped HTML Source (Strictly Plain Text — Rendered Escaped) */}
      {showRawHtml && version.contentFormat === 'HTML' && (
        <div className="rounded-lg border border-[#CBD5E1] bg-[#0F172A] overflow-hidden">
          <div className="px-3.5 py-2 border-b border-[#1E293B] flex items-center justify-between text-[11px] text-[#94A3B8]">
            <span className="inline-flex items-center gap-1.5 font-mono">
              <AlertCircle className="h-3.5 w-3.5 text-[#F59E0B]" />
              Escaped Raw Source HTML (Non-Executable Read-Only View)
            </span>
            <span className="font-mono">v{version.versionNumber}</span>
          </div>
          <pre className="p-3.5 text-[11.5px] leading-relaxed font-mono text-[#E2E8F0] overflow-x-auto whitespace-pre-wrap break-words">
            {version.rawContent}
          </pre>
        </div>
      )}
    </div>
  );
}
