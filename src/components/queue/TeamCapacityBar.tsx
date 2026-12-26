'use client';

import * as React from 'react';
import { Scale, Users } from 'lucide-react';
import { ACTOR_ROLE_LABELS } from '@/lib/domain/enums';
import type { ReviewerDTO } from '@/lib/domain/types';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/components/ui/toast';
import { useWorkspace } from '@/components/shell/WorkspaceProvider';

interface TeamCapacityBarProps {
  reviewers: ReviewerDTO[];
  loading: boolean;
  onMutated: () => Promise<void>;
}

export function TeamCapacityBar({
  reviewers,
  loading,
  onMutated,
}: TeamCapacityBarProps) {
  const { actorName, actorRole, bumpWorkspaceRevision } = useWorkspace();
  const { toast } = useToast();

  const [togglingId, setTogglingId] = React.useState<string | null>(null);
  const [balancing, setBalancing] = React.useState(false);

  const handleToggleOoo = async (reviewer: ReviewerDTO, nextOoo: boolean) => {
    setTogglingId(reviewer.id);
    try {
      const res = await fetch(
        `/api/reviewers/${encodeURIComponent(reviewer.id)}/ooo`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            isOoo: nextOoo,
            actorName,
            actorRole,
          }),
        },
      );

      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        reroutedCount?: number;
        reroutedAssetIds?: string[];
      };

      if (!res.ok) {
        toast({
          title: 'Unable to update reviewer OOO status',
          description: data.error || `Server returned HTTP ${res.status}`,
          variant: 'error',
        });
        return;
      }

      await onMutated();
      bumpWorkspaceRevision();

      if (nextOoo) {
        const count = data.reroutedCount ?? 0;
        toast({
          title: `${reviewer.name} marked Out of Office`,
          description:
            count > 0
              ? `Instantly rerouted ${count} open review${count === 1 ? '' : 's'} to available peer capacity and logged REVIEWER_OOO_REROUTED.`
              : 'Marked OOO; no open reviews required rerouting.',
          variant: 'warning',
        });
      } else {
        toast({
          title: `${reviewer.name} back online`,
          description: 'Reviewer is available for queue triage and Auto-Balance.',
          variant: 'success',
        });
      }
    } catch (err) {
      toast({
        title: 'OOO update failed',
        description:
          err instanceof Error ? err.message : 'Network error updating reviewer.',
        variant: 'error',
      });
    } finally {
      setTogglingId(null);
    }
  };

  const handleAutoBalance = async () => {
    setBalancing(true);
    try {
      const res = await fetch('/api/reviewers/auto-balance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ actorName, actorRole }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        movedCount?: number;
        reassignedCount?: number;
      };

      if (!res.ok) {
        toast({
          title: 'Auto-Balance failed',
          description: data.error || `Server returned HTTP ${res.status}`,
          variant: 'error',
        });
        return;
      }

      await onMutated();
      bumpWorkspaceRevision();

      const moved = data.movedCount ?? data.reassignedCount ?? 0;
      toast({
        title:
          moved > 0
            ? `Queue Auto-Balanced (${moved} reassigned)`
            : 'Queue already balanced',
        description:
          moved > 0
            ? 'Open reviews evenly distributed across available reviewer capacity.'
            : 'All active compliance and legal reviews are already evenly distributed.',
        variant: 'success',
      });
    } catch (err) {
      toast({
        title: 'Auto-Balance error',
        description:
          err instanceof Error ? err.message : 'Unable to balance queue.',
        variant: 'error',
      });
    } finally {
      setBalancing(false);
    }
  };

  return (
    <section
      aria-label="Team capacity and out-of-office rerouting"
      className="border-b border-[#E2E8F0] bg-white px-4 py-2 min-w-0"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#64748B] shrink-0 whitespace-nowrap mr-0.5">
            <Users className="h-3.5 w-3.5 text-[#64748B]" aria-hidden="true" />
            <span>Team Capacity</span>
          </div>

          {loading && reviewers.length === 0 ? (
            <div className="flex items-center gap-2">
              {Array.from({ length: 3 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-7 w-52 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] animate-pulse"
                />
              ))}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5">
              {reviewers.map((rev) => {
                const isLegal = rev.role === 'LEGAL_APPROVER';
                const ratio =
                  rev.maxCapacity > 0
                    ? Math.min(100, Math.round((rev.activeAssignedCount / rev.maxCapacity) * 100))
                    : 0;
                const barColor = rev.isOoo
                  ? 'bg-[#CBD5E1]'
                  : ratio >= 90
                    ? 'bg-[#DC2626]'
                    : ratio >= 67
                      ? 'bg-[#D97706]'
                      : 'bg-[#059669]';

                return (
                  <div
                    key={rev.id}
                    className={cn(
                      'inline-flex items-center gap-2 px-2 py-1 rounded-md border transition-colors whitespace-nowrap shrink-0',
                      rev.isOoo
                        ? 'bg-[#FFFBEB]/60 border-[#FDE68A]'
                        : 'bg-[#F8FAFC] border-[#E2E8F0]',
                    )}
                  >
                    {/* Reviewer identity */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={cn(
                          'text-xs font-medium whitespace-nowrap',
                          rev.isOoo
                            ? 'text-[#92400E] line-through decoration-[#D97706]/60'
                            : 'text-[#0F172A]',
                        )}
                      >
                        {rev.name}
                      </span>
                      <Badge
                        tone={isLegal ? 'rose' : 'blue'}
                        size="xs"
                        className="px-1.5"
                      >
                        {isLegal ? 'Legal' : ACTOR_ROLE_LABELS[rev.role]}
                      </Badge>
                    </div>

                    {/* Utilization meter */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      <div className="w-10 h-1.5 rounded-full bg-[#E2E8F0] overflow-hidden">
                        <div
                          className={cn('h-full rounded-full transition-all', barColor)}
                          style={{ width: `${ratio}%` }}
                        />
                      </div>
                      <span className="font-mono text-[11px] font-medium text-[#334155] tabular-nums">
                        {rev.activeAssignedCount}/{rev.maxCapacity}
                      </span>
                    </div>

                    {/* OOO Switch */}
                    <div className="pl-1.5 border-l border-[#E2E8F0] flex items-center gap-1 shrink-0">
                      <Switch
                        size="sm"
                        tone="amber"
                        checked={rev.isOoo}
                        disabled={togglingId === rev.id}
                        aria-label={`Toggle Out of Office for ${rev.name}`}
                        onCheckedChange={(checked) =>
                          void handleToggleOoo(rev, checked)
                        }
                      />
                      <span
                        className={cn(
                          'font-mono text-[10px] font-semibold uppercase tracking-wide whitespace-nowrap',
                          rev.isOoo ? 'text-[#B45309]' : 'text-[#64748B]',
                        )}
                      >
                        OOO
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Auto-Balance Button */}
        <Button
          variant="outline"
          size="xs"
          loading={balancing}
          onClick={() => void handleAutoBalance()}
          className="shrink-0 whitespace-nowrap"
          title="Re-distribute open reviews evenly across available non-OOO reviewers"
        >
          <Scale className="h-3.5 w-3.5 text-[#475569]" aria-hidden="true" />
          Auto-Balance Queue
        </Button>
      </div>
    </section>
  );
}
