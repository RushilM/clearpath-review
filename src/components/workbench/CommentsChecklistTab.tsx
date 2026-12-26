'use client';

import * as React from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  MessageSquare,
  Quote,
  Send,
  XCircle,
} from 'lucide-react';
import { ACTOR_ROLE_LABELS } from '@/lib/domain/enums';
import type {
  AssetDetailDTO,
  AssetVersionDTO,
  CommentDTO,
  FindingDTO,
} from '@/lib/domain/types';
import { formatRelativeTime } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { FieldLabel, Input, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { useWorkspace } from '@/components/shell/WorkspaceProvider';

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
}

export function CommentsChecklistTab({
  detail,
  selectedVersion,
  findingsForVersion,
  attestations,
  onAttestationsChange,
  onCommentAdded,
}: CommentsChecklistTabProps) {
  const { actorName, actorRole } = useWorkspace();
  const { toast } = useToast();

  const [quotedText, setQuotedText] = React.useState('');
  const [commentBody, setCommentBody] = React.useState('');
  const [posting, setPosting] = React.useState(false);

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
        toast({
          title: 'Could not post comment',
          description: data.error || `Server returned HTTP ${res.status}`,
          variant: 'error',
        });
        return;
      }

      setCommentBody('');
      setQuotedText('');
      toast({
        title: 'Comment recorded',
        description: `Anchored to v${selectedVersion.versionNumber} and logged to audit history.`,
        variant: 'success',
        durationMs: 2600,
      });
      await onCommentAdded();
    } catch (err) {
      toast({
        title: 'Comment submission failed',
        description:
          err instanceof Error ? err.message : 'Unable to post comment.',
        variant: 'error',
      });
    } finally {
      setPosting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* 1. Derived Pre-Approval Verification Checklist */}
      <div className="rounded-lg border border-[#E2E8F0] bg-white overflow-hidden">
        <div className="px-3.5 py-2.5 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <ClipboardCheck className="h-3.5 w-3.5 text-[#0F172A]" />
            <h3 className="text-xs font-semibold text-[#0F172A]">
              Pre-Approval Verification Checklist
            </h3>
          </div>
          <Badge tone="outline" size="xs">
            Logged on Approve
          </Badge>
        </div>

        <div className="p-3.5 space-y-2.5">
          {/* Deterministic Automated Checks */}
          <div className="space-y-1.5">
            <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#64748B]">
              Automated Deterministic Checks (v{selectedVersion.versionNumber})
            </div>

            {[
              {
                label: 'Live Rate Card Match',
                ok: !hasRateDrift,
                detail: hasRateDrift
                  ? 'RATE-DRIFT-01 open — quoted rate diverges from Live Rate Card'
                  : detail.rateCard
                    ? `Verified against ${detail.rateCard.id} v${detail.rateCard.version}`
                    : 'No rate divergence detected',
              },
              {
                label: 'Mandatory Statutory Disclosures Present',
                ok: !hasDisclosureGap,
                detail: hasDisclosureGap
                  ? 'One or more required Reg Z / Reg N / FTC / FCRA disclosures missing'
                  : 'All triggered statutory disclosures verified',
              },
              {
                label: 'Zero Unmitigated Critical Hard-Stops',
                ok: !hasCriticalHardStop,
                detail: hasCriticalHardStop
                  ? 'Open CRITICAL finding(s) block final approval'
                  : 'Clear of open CRITICAL blockers',
              },
            ].map((item) => (
              <div
                key={item.label}
                className="flex items-start gap-2 text-xs py-1"
              >
                {item.ok ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#059669] shrink-0 mt-0.5" />
                ) : (
                  <XCircle className="h-3.5 w-3.5 text-[#DC2626] shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <div className="font-medium text-[#0F172A]">{item.label}</div>
                  <div className="text-[11px] text-[#64748B]">{item.detail}</div>
                </div>
              </div>
            ))}
          </div>

          {/* 2 Reviewer Attestations */}
          <div className="pt-2.5 border-t border-[#F1F5F9] space-y-2">
            <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#64748B]">
              Reviewer Attestations (attached to audit event on Approve)
            </div>

            <label className="flex items-start gap-2.5 p-2 rounded-md border border-[#E2E8F0] hover:bg-[#F8FAFC] cursor-pointer">
              <input
                type="checkbox"
                checked={attestations.ratesVerified}
                onChange={(e) =>
                  onAttestationsChange({
                    ...attestations,
                    ratesVerified: e.target.checked,
                  })
                }
                className="mt-0.5 h-3.5 w-3.5 rounded border-[#CBD5E1] accent-[#059669]"
              />
              <span className="text-xs text-[#334155] leading-snug">
                I verified all quoted APRs, origination/annual fees, and
                representative payment examples match ClearPath&apos;s active
                Live Rate Card.
              </span>
            </label>

            <label className="flex items-start gap-2.5 p-2 rounded-md border border-[#E2E8F0] hover:bg-[#F8FAFC] cursor-pointer">
              <input
                type="checkbox"
                checked={attestations.disclosuresVerified}
                onChange={(e) =>
                  onAttestationsChange({
                    ...attestations,
                    disclosuresVerified: e.target.checked,
                  })
                }
                className="mt-0.5 h-3.5 w-3.5 rounded border-[#CBD5E1] accent-[#059669]"
              />
              <span className="text-xs text-[#334155] leading-snug">
                I verified mandatory statutory disclosures, channel limits, and
                promotional expiration dates are clear and conspicuous.
              </span>
            </label>
          </div>
        </div>
      </div>

      {/* 2. Span-Anchored Threaded Comments */}
      <div className="rounded-lg border border-[#E2E8F0] bg-white overflow-hidden">
        <div className="px-3.5 py-2.5 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <MessageSquare className="h-3.5 w-3.5 text-[#0F172A]" />
            <h3 className="text-xs font-semibold text-[#0F172A]">
              Review Thread ({detail.comments.length})
            </h3>
          </div>
          <span className="text-[11px] text-[#64748B]">
            Anchored to v{selectedVersion.versionNumber}
          </span>
        </div>

        <div className="divide-y divide-[#F1F5F9]">
          {detail.comments.length === 0 ? (
            <div className="p-5 text-center text-xs text-[#64748B]">
              No comments yet. Anchor feedback to a specific phrase below to
              eliminate email back-and-forth.
            </div>
          ) : (
            detail.comments.map((cmt: CommentDTO) => {
              const verNum = versionNumberById.get(cmt.assetVersionId);
              return (
                <div key={cmt.id} className="p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-xs font-semibold text-[#0F172A] truncate">
                        {cmt.authorName}
                      </span>
                      <Badge tone="outline" size="xs">
                        {ACTOR_ROLE_LABELS[cmt.authorRole]}
                      </Badge>
                      {verNum !== undefined && (
                        <Badge tone="slate" size="xs" mono>
                          v{verNum}
                        </Badge>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {cmt.isResolved && (
                        <Badge tone="emerald" size="xs">
                          Resolved
                        </Badge>
                      )}
                      <span className="text-[11px] text-[#94A3B8]">
                        {formatRelativeTime(cmt.createdAt)}
                      </span>
                    </div>
                  </div>

                  {cmt.quotedText && (
                    <div className="px-2.5 py-1.5 rounded bg-[#F8FAFC] border-l-2 border-[#2563EB] flex items-start gap-1.5 text-[11.5px] text-[#475569]">
                      <Quote className="h-3 w-3 text-[#2563EB] shrink-0 mt-0.5" />
                      <span className="line-clamp-3 italic">
                        &ldquo;{cmt.quotedText}&rdquo;
                      </span>
                    </div>
                  )}

                  <p className="text-xs text-[#334155] leading-relaxed whitespace-pre-wrap">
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
          className="p-3.5 border-t border-[#E2E8F0] bg-[#F8FAFC] space-y-2.5"
        >
          <div>
            <FieldLabel htmlFor="comment-quote" className="text-[11px]">
              Anchor to Exact Phrase (optional)
            </FieldLabel>
            <Input
              id="comment-quote"
              value={quotedText}
              onChange={(e) => setQuotedText(e.target.value)}
              placeholder='e.g. "instant funding" or "7.49% APR"'
              className="h-8 text-xs bg-white"
            />
          </div>

          <div>
            <FieldLabel htmlFor="comment-body" required className="text-[11px]">
              Comment as {actorName} ({ACTOR_ROLE_LABELS[actorRole]})
            </FieldLabel>
            <Textarea
              id="comment-body"
              value={commentBody}
              onChange={(e) => setCommentBody(e.target.value)}
              placeholder="Document exact wording adjustment or regulatory nuance..."
              rows={3}
              className="text-xs bg-white min-h-[72px]"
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
              Post Comment
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
