'use client';

import * as React from 'react';
import { Code2, Edit3, RotateCcw, Save, ShieldAlert, Sparkles } from 'lucide-react';
import { SEVERITY_RANK, type Severity } from '@/lib/domain/enums';
import { formatDisplayPartnerUrl } from '@/lib/domain/rewrite-guard';
import type {
  AssetSummaryDTO,
  AssetVersionDTO,
  FindingDTO,
} from '@/lib/domain/types';
import { cn } from '@/lib/utils';
import { Button, Textarea } from '@/components/ui';

interface RedlineCanvasProps {
  asset: AssetSummaryDTO;
  version: AssetVersionDTO;
  isCurrentVersion: boolean;
  /** Must already be strictly filtered to selectedVersion.id */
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
}

interface TextSegment {
  text: string;
  start: number;
  end: number;
  finding: FindingDTO | null;
}

const OPEN_SPAN_CLASSES: Record<Severity, { idle: string; active: string }> = {
  CRITICAL: {
    idle: 'bg-danger-bg text-ink px-0.5 rounded-[3px] underline decoration-danger decoration-2 underline-offset-4',
    active:
      'bg-danger-bg text-ink px-0.5 rounded-[3px] underline decoration-danger decoration-2 underline-offset-4 ring-2 ring-danger/35',
  },
  HIGH: {
    idle: 'bg-warning-bg text-ink px-0.5 rounded-[3px] underline decoration-warning decoration-2 underline-offset-4',
    active:
      'bg-warning-bg text-ink px-0.5 rounded-[3px] underline decoration-warning decoration-2 underline-offset-4 ring-2 ring-warning/35',
  },
  MEDIUM: {
    idle: 'bg-info-bg text-ink px-0.5 rounded-[3px] underline decoration-info decoration-2 underline-offset-4',
    active:
      'bg-info-bg text-ink px-0.5 rounded-[3px] underline decoration-info decoration-2 underline-offset-4 ring-2 ring-info/35',
  },
  ADVISORY: {
    idle: 'bg-surface-subtle text-ink px-0.5 rounded-[3px] underline decoration-ink-tertiary decoration-1 underline-offset-4',
    active:
      'bg-surface-active text-ink px-0.5 rounded-[3px] underline decoration-ink decoration-2 underline-offset-4 ring-2 ring-focus/30',
  },
};

type FindingWithSpan = FindingDTO & { spanStart: number; spanEnd: number };

/**
 * Strictly highlights ONLY OPEN findings belonging to the currently selected version.
 * Resolved or dismissed findings NEVER receive redline underlines.
 */
function buildOpenHighlightedSegments(
  text: string,
  versionId: string,
  findings: FindingDTO[],
): TextSegment[] {
  const openSpanFindings = findings
    .filter(
      (f): f is FindingWithSpan =>
        f.assetVersionId === versionId &&
        f.status === 'OPEN' &&
        f.spanStart !== null &&
        f.spanEnd !== null &&
        f.spanStart >= 0 &&
        f.spanEnd > f.spanStart &&
        f.spanEnd <= text.length,
    )
    .sort((a, b) => {
      if (a.spanStart !== b.spanStart) return a.spanStart - b.spanStart;
      return SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
    });

  const accepted: FindingWithSpan[] = [];
  for (const finding of openSpanFindings) {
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
}: RedlineCanvasProps) {
  const [showRawHtml, setShowRawHtml] = React.useState(false);
  const spanRefs = React.useRef<Map<string, HTMLButtonElement>>(new Map());

  const segments = React.useMemo(
    () =>
      buildOpenHighlightedSegments(version.canonicalText, version.id, findings),
    [version.canonicalText, version.id, findings],
  );

  React.useEffect(() => {
    if (!activeFindingId || isEditingDraft) return;
    const el = spanRefs.current.get(activeFindingId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeFindingId, isEditingDraft]);

  const cf = asset.metadata?.channelFields;
  const hasCloaking = Boolean(version.securityTelemetry?.hasCloaking);
  const nextVersionNumber = asset.currentVersionNumber + 1;

  const showSubjectRow = asset.channel === 'EMAIL' && Boolean(cf?.subject);
  const showHeadlineRow =
    asset.channel === 'PAID_SEARCH' &&
    Boolean(cf?.headline) &&
    cf?.headline?.trim() !== version.canonicalText.trim();
  const rawDisplayUrl =
    cf?.displayUrl || cf?.monitoredUrl || asset.metadata?.sourceUrl || null;
  const displayUrl = rawDisplayUrl
    ? formatDisplayPartnerUrl(rawDisplayUrl)
    : null;

  return (
    <div className="space-y-4">
      {/* Subtle Cloaking Notice if DOM sanitizer stripped hidden elements */}
      {hasCloaking && (
        <div className="rounded-lg border border-danger-border bg-danger-bg px-4 py-3 flex items-start gap-2.5 text-xs text-danger-text">
          <ShieldAlert className="h-4 w-4 text-danger shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            <span className="font-semibold">
              {version.securityTelemetry?.hiddenArtifactCount ?? 1} hidden DOM
              element
              {(version.securityTelemetry?.hiddenArtifactCount ?? 1) === 1
                ? ''
                : 's'}{' '}
              quarantined.
            </span>{' '}
            Only consumer-visible text is shown below. Hidden markup and
            prompt-override comments were stripped and quarantined safely as
            escaped text.
          </p>
        </div>
      )}

      {/* Framed Marketing Copy Document OR Working Draft Editor */}
      {isEditingDraft ? (
        <article className="rounded-lg border border-line-strong bg-surface overflow-hidden">
          <div className="px-5 py-3 border-b border-line-subtle bg-canvas flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-ink">
              <Edit3 className="h-3.5 w-3.5 text-ink-tertiary shrink-0" />
              <span className="font-medium">
                Editing working draft
              </span>
              <span className="text-ink-tertiary tabular-nums">
                · Saves as v{nextVersionNumber}
              </span>
              {draftDirty && (
                <span className="text-info-text font-medium">· Unsaved</span>
              )}
            </div>
            <span className="text-xs text-ink-tertiary tabular-nums">
              {workingDraft.length} chars
            </span>
          </div>

          <div className="p-5">
            <Textarea
              value={workingDraft}
              onChange={(e) => onWorkingDraftChange(e.target.value)}
              rows={9}
              aria-label="Working draft marketing copy"
              className="text-[14.5px] leading-relaxed text-ink min-h-[200px]"
              placeholder="Revise copy or apply suggested fixes and approved disclosures below..."
            />
          </div>

          <div className="px-5 py-3 border-t border-line-subtle bg-canvas flex flex-wrap items-center justify-between gap-2">
            <Button
              variant="ghost"
              size="xs"
              onClick={onDiscardDraft}
              disabled={savingVersion}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Discard
            </Button>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="xs"
                loading={runningAiScan}
                onClick={() => void onRunDeepAiScan()}
              >
                <Sparkles className="h-3.5 w-3.5 text-ink-tertiary" />
                Preview re-scan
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
        </article>
      ) : (
        <article className="rounded-lg border border-line bg-surface p-6 space-y-5">
          {/* Optional Subject / Ad Headline Header */}
          {showSubjectRow && (
            <>
              <div className="space-y-1">
                <div className="text-xs font-medium text-ink-tertiary">
                  Subject line
                </div>
                <h3 className="text-[16px] font-semibold tracking-[-0.015em] text-ink leading-snug">
                  {cf?.subject}
                </h3>
              </div>
              <div className="h-px bg-line-subtle" />
            </>
          )}

          {showHeadlineRow && (
            <>
              <div className="space-y-1">
                <div className="text-xs font-medium text-ink-tertiary">
                  Ad headline
                </div>
                <h3 className="text-[16px] font-semibold tracking-[-0.015em] text-ink leading-snug">
                  {cf?.headline}
                </h3>
              </div>
              <div className="h-px bg-line-subtle" />
            </>
          )}

          {/* Primary Copy Body with Open-Only Redline Underlines */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-medium text-ink-tertiary">
                Primary copy
              </span>

              <div className="flex items-center gap-2">
                {version.contentFormat === 'HTML' && (
                  <button
                    type="button"
                    onClick={() => setShowRawHtml((prev) => !prev)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-ink-tertiary hover:text-ink transition-colors duration-100 cursor-pointer"
                  >
                    <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{showRawHtml ? 'Hide source' : 'Escaped HTML'}</span>
                  </button>
                )}

                {isCurrentVersion && (
                  <button
                    type="button"
                    onClick={onStartEditDraft}
                    className="inline-flex items-center gap-1 text-xs font-medium text-ink-secondary hover:text-ink transition-colors duration-100 cursor-pointer"
                  >
                    <Edit3 className="h-3.5 w-3.5 text-ink-tertiary" aria-hidden="true" />
                    <span>Edit copy</span>
                  </button>
                )}
              </div>
            </div>

            <div className="text-[15px] leading-[1.7] text-ink whitespace-pre-wrap break-words tabular-nums">
              {segments.map((seg, idx) => {
                if (!seg.finding) {
                  return <React.Fragment key={idx}>{seg.text}</React.Fragment>;
                }

                const f = seg.finding;
                const isActive = activeFindingId === f.id;
                const tone = OPEN_SPAN_CLASSES[f.severity];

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
                    title={`${f.title} (${f.statutoryCitation})`}
                    className={cn(
                      'inline text-left transition-colors duration-100 cursor-pointer align-baseline',
                      isActive ? tone.active : tone.idle,
                    )}
                  >
                    {seg.text}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Optional Quiet Footer Field (Display URL / Monitored URL / SMS Window) */}
          {(displayUrl || (asset.channel === 'SMS' && cf?.sendTimeLocal)) && (
            <div className="pt-1 flex flex-wrap items-center justify-between gap-3 text-xs text-ink-tertiary">
              {displayUrl && (
                <div className="space-y-0.5 min-w-0">
                  <div className="font-medium text-ink-tertiary">
                    {asset.channel === 'PAID_SEARCH'
                      ? 'Display URL'
                      : 'Monitored URL'}
                  </div>
                  <div className="text-ink-secondary truncate tabular-nums">
                    {displayUrl}
                  </div>
                </div>
              )}

              {asset.channel === 'SMS' && cf?.sendTimeLocal && (
                <div className="space-y-0.5">
                  <div className="font-medium text-ink-tertiary">
                    Scheduled send time
                  </div>
                  <div className="text-ink-secondary tabular-nums">
                    {cf.sendTimeLocal}
                    {cf.timezone ? ` (${cf.timezone})` : ''}
                  </div>
                </div>
              )}
            </div>
          )}
        </article>
      )}

      {/* Optional Escaped Raw HTML Viewer (Read-Only Plain Text) */}
      {showRawHtml && version.contentFormat === 'HTML' && !isEditingDraft && (
        <div className="rounded-lg border border-line bg-canvas overflow-hidden">
          <div className="px-4 py-2 border-b border-line-subtle flex items-center justify-between text-xs text-ink-tertiary">
            <span>Escaped HTML source (non-executable)</span>
            <span className="tabular-nums">v{version.versionNumber}</span>
          </div>
          <pre className="p-4 text-xs leading-relaxed font-mono text-ink-secondary overflow-x-auto whitespace-pre-wrap break-words m-0">
            {version.rawContent}
          </pre>
        </div>
      )}
    </div>
  );
}
