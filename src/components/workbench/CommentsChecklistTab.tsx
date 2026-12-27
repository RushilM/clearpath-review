'use client';

import * as React from 'react';
import { Quote, Send } from 'lucide-react';
import { toast } from 'sonner';
import { ACTOR_ROLE_LABELS } from '@/lib/domain/enums';
import type {
  AssetDetailDTO,
  AssetVersionDTO,
  CommentDTO,
  FindingDTO,
} from '@/lib/domain/types';
import { formatRelativeTime } from '@/lib/utils';
import { Button, FieldLabel, Input, StatusDot, Textarea } from '@/components/ui';
import { useWorkspace } from '@/components/shell';

export interface ChecklistAttestationState {
  ratesVerified: boolean;
  disclosuresVerified: boolean;
}

interface CommentsChecklistTabProps {
  detail: AssetDetailDTO;
  selectedVersion: AssetVersionDTO;
  findingsForVersion: FindingDTO[];
  attestations: ChecklistAttestationState;
  onAttestationsChange: (next: ChecklistAttestationState) => void;
  onCommentAdded: () => Promise<void>;
  prefillQuote?: string | null;
}

export function CommentsChecklistTab({
  detail,
  selectedVersion,
  findingsForVersion,
  attestations,
  onAttestationsChange,
  onCommentAdded,
  prefillQuote,
}: CommentsChecklistTabProps) {
  const { actorName, actorRole } = useWorkspace();

  const [quotedText, setQuotedText] = React.useState(prefillQuote ?? '');
  const [commentBody, setCommentBody] = React.useState('');
  const [posting, setPosting] = React.useState(false);

  React.useEffect(() => {
    if (prefillQuote) {
      setQuotedText(prefillQuote);
    }
  }, [prefillQuote]);

  const openFindings = findingsForVersion.filter((f) => f.status === 'OPEN');
  const hasRateDrift = openFindings.some((f) => f.ruleId === 'RATE-DRIFT-01');
  const hasDisclosureGap = openFindings.some((f) =>
    [
      'REGZ-CC-01',
      'REGZ-CC-02',
      'REGZ-CL-01',
      'REGZ-MTG-01',
      'REGN-MTG-01',
      'REGN-MTG-02',
      'FTC-AFF-01',
      'FCRA-01',
    ].includes(f.ruleId),
  );
  const hasCriticalHardStop = openFindings.some(
    (f) => f.severity === 'CRITICAL',
  );

  const versionNumberById = React.useMemo(() => {
    const map = new Map<string, number>();
    detail.versions.forEach((v) => map.set(v.id, v.versionNumber));
    return map;
  }, [detail.versions]);

  const handleSubmitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedBody = commentBody.trim();
    if (!trimmedBody) return;

    const trimmedQuote = quotedText.trim();
    let spanStart: number | null = null;
    let spanEnd: number | null = null;

    if (trimmedQuote) {
      const idx = selectedVersion.canonicalText
        .toLowerCase()
        .indexOf(trimmedQuote.toLowerCase());
      if (idx !== -1) {
        spanStart = idx;
        spanEnd = idx + trimmedQuote.length;
      }
    }

    setPosting(true);
    try {
      const res = await fetch(
        `/api/assets/${encodeURIComponent(detail.asset.id)}/comments`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            assetVersionId: selectedVersion.id,
            authorName: actorName,
            authorRole: actorRole,
            body: trimmedBody,
            spanStart,
            spanEnd,
            quotedText: trimmedQuote || null,
          }),
        },
      );

      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast.error('Could not post comment', {
          description: data.error || `Server returned HTTP ${res.status}`,
        });
        return;
      }

      setCommentBody('');
      setQuotedText('');
      toast.success('Comment added', {
        description: `Anchored to v${selectedVersion.versionNumber} and logged to audit trail.`,
      });
      await onCommentAdded();
    } catch (err) {
      toast.error('Comment submission failed', {
        description:
          err instanceof Error ? err.message : 'Unable to post comment.',
      });
    } finally {
      setPosting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* 1. Verification Checklist */}
      <section className="rounded-lg border border-line bg-surface overflow-hidden">
        <div className="px-4 py-2.5 border-b border-line-subtle bg-canvas flex items-center justify-between gap-2">
          <h3 className="text-[13px] font-semibold text-ink">
            Pre-approval checklist
          </h3>
          <span className="text-xs text-ink-tertiary">Logged on approve</span>
        </div>

        <div className="p-4 space-y-3">
          <div className="space-y-2">
            {[
              {
                label: 'Live Rate Card match',
                ok: !hasRateDrift,
                detail: hasRateDrift
                  ? 'Quoted rate diverges from active Live Rate Card.'
                  : detail.rateCard
                    ? `Verified against Live Rate Card v${detail.rateCard.version}.`
                    : 'No rate divergence detected.',
              },
              {
                label: 'Required statutory disclosures',
                ok: !hasDisclosureGap,
                detail: hasDisclosureGap
                  ? 'One or more triggered disclosures are still missing.'
                  : 'All triggered statutory disclosures verified.',
              },
              {
                label: 'Zero unmitigated critical blockers',
                ok: !hasCriticalHardStop,
                detail: hasCriticalHardStop
                  ? 'Open critical finding(s) block final approval.'
                  : 'Clear of open critical blockers.',
              },
            ].map((item) => (
              <div key={item.label} className="space-y-0.5 text-xs">
                <StatusDot
                  tone={item.ok ? 'success' : 'danger'}
                  emphasis="semantic"
                  label={item.label}
                />
                <div className="text-ink-tertiary pl-3">{item.detail}</div>
              </div>
            ))}
          </div>

          <div className="pt-3 border-t border-line-subtle space-y-2">
            <div className="text-xs font-medium text-ink-secondary">
              Reviewer attestations
            </div>

            <label className="flex items-start gap-2.5 p-2.5 rounded-md border border-line hover:bg-surface-hover cursor-pointer transition-colors duration-100">
              <input
                type="checkbox"
                checked={attestations.ratesVerified}
                onChange={(e) =>
                  onAttestationsChange({
                    ...attestations,
                    ratesVerified: e.target.checked,
                  })
                }
                className="mt-0.5 h-3.5 w-3.5 rounded border-line-strong accent-primary"
              />
              <span className="text-xs text-ink-secondary leading-snug">
                Verified quoted APRs, fees, and representative payment examples
                against ClearPath&apos;s active Live Rate Card.
              </span>
            </label>

            <label className="flex items-start gap-2.5 p-2.5 rounded-md border border-line hover:bg-surface-hover cursor-pointer transition-colors duration-100">
              <input
                type="checkbox"
                checked={attestations.disclosuresVerified}
                onChange={(e) =>
                  onAttestationsChange({
                    ...attestations,
                    disclosuresVerified: e.target.checked,
                  })
                }
                className="mt-0.5 h-3.5 w-3.5 rounded border-line-strong accent-primary"
              />
              <span className="text-xs text-ink-secondary leading-snug">
                Verified mandatory disclosures, channel constraints, and offer
                expiration dates are clear and conspicuous.
              </span>
            </label>
          </div>
        </div>
      </section>

      {/* 2. Review Thread */}
      <section className="rounded-lg border border-line bg-surface overflow-hidden">
        <div className="px-4 py-2.5 border-b border-line-subtle bg-canvas flex items-center justify-between gap-2">
          <h3 className="text-[13px] font-semibold text-ink tabular-nums">
            Comments ({detail.comments.length})
          </h3>
          <span className="text-xs text-ink-tertiary tabular-nums">
            v{selectedVersion.versionNumber}
          </span>
        </div>

        <div className="divide-y divide-line-subtle">
          {detail.comments.length === 0 ? (
            <div className="p-5 text-center text-xs text-ink-tertiary">
              No comments yet. Anchor notes to a specific phrase below.
            </div>
          ) : (
            detail.comments.map((cmt: CommentDTO) => {
              const verNum = versionNumberById.get(cmt.assetVersionId);
              return (
                <div key={cmt.id} className="p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0 text-xs">
                      <span className="font-medium text-ink truncate">
                        {cmt.authorName}
                      </span>
                      <span className="text-ink-tertiary">
                        · {ACTOR_ROLE_LABELS[cmt.authorRole]}
                      </span>
                      {verNum !== undefined && (
                        <span className="text-ink-tertiary tabular-nums">
                          · v{verNum}
                        </span>
                      )}
                    </div>
                    <span className="text-xs text-ink-muted shrink-0 tabular-nums">
                      {formatRelativeTime(cmt.createdAt)}
                    </span>
                  </div>

                  {cmt.quotedText && (
                    <div className="px-3 py-1.5 rounded bg-canvas border-l-2 border-line-strong flex items-start gap-1.5 text-xs text-ink-secondary">
                      <Quote className="h-3 w-3 text-ink-tertiary shrink-0 mt-0.5" />
                      <span className="line-clamp-3 italic">
                        &ldquo;{cmt.quotedText}&rdquo;
                      </span>
                    </div>
                  )}

                  <p className="text-xs text-ink-secondary leading-relaxed whitespace-pre-wrap">
                    {cmt.body}
                  </p>
                </div>
              );
            })
          )}
        </div>

        {/* Add Comment Composer */}
        <form
          onSubmit={(e) => void handleSubmitComment(e)}
          className="p-4 border-t border-line-subtle bg-canvas space-y-3"
        >
          <div>
            <FieldLabel htmlFor="comment-quote">
              Anchor phrase (optional)
            </FieldLabel>
            <Input
              id="comment-quote"
              value={quotedText}
              onChange={(e) => setQuotedText(e.target.value)}
              placeholder='e.g. "instant funding" or "7.49% APR"'
            />
          </div>

          <div>
            <FieldLabel htmlFor="comment-body" required>
              Add comment as {actorName}
            </FieldLabel>
            <Textarea
              id="comment-body"
              value={commentBody}
              onChange={(e) => setCommentBody(e.target.value)}
              placeholder="Document exact copy change or statutory nuance..."
              rows={3}
              className="min-h-[72px]"
            />
          </div>

          <div className="flex justify-end">
            <Button
              type="submit"
              variant="primary"
              size="xs"
              loading={posting}
              disabled={!commentBody.trim()}
            >
              <Send className="h-3 w-3" />
              Post comment
            </Button>
          </div>
        </form>
      </section>
    </div>
  );
}
