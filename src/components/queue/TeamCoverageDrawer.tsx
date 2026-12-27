'use client';

import * as React from 'react';
import { Scale } from 'lucide-react';
import { toast } from 'sonner';
import { ACTOR_ROLE_LABELS } from '@/lib/domain/enums';
import type { ReviewerDTO } from '@/lib/domain/types';
import { cn } from '@/lib/utils';
import {
  Button,
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  StatusDot,
  Switch,
} from '@/components/ui';
import { useWorkspace } from '@/components/shell';

interface TeamCoverageDrawerProps {
  onMutated?: () => Promise<void> | void;
}

function getInitials(name: string): string {
  const cleaned = name
    .replace(/,?\s*Esq\.?/i, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (cleaned.length === 0) return 'RV';
  if (cleaned.length === 1) return cleaned[0].slice(0, 2).toUpperCase();
  return `${cleaned[0][0]}${cleaned[cleaned.length - 1][0]}`.toUpperCase();
}

export function TeamCoverageDrawer({ onMutated }: TeamCoverageDrawerProps) {
  const {
    actorName,
    actorRole,
    reviewers,
    teamDrawerOpen,
    setTeamDrawerOpen,
    refreshReviewers,
    refreshWorkspaceCounts,
    bumpWorkspaceRevision,
  } = useWorkspace();

  const [togglingId, setTogglingId] = React.useState<string | null>(null);
  const [balancing, setBalancing] = React.useState(false);

  React.useEffect(() => {
    if (teamDrawerOpen) {
      void refreshReviewers();
    }
  }, [teamDrawerOpen, refreshReviewers]);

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
      };

      if (!res.ok) {
        toast.error('Could not update reviewer status', {
          description: data.error || `Server returned HTTP ${res.status}`,
        });
        return;
      }

      await Promise.all([refreshReviewers(), refreshWorkspaceCounts()]);
      bumpWorkspaceRevision();
      if (onMutated) {
        await onMutated();
      }

      if (nextOoo) {
        const count = data.reroutedCount ?? 0;
        toast.info(`${reviewer.name} set Out of Office`, {
          description:
            count > 0
              ? `Rerouted ${count} open review${count === 1 ? '' : 's'} to available team capacity.`
              : 'No open reviews needed rerouting.',
        });
      } else {
        toast.success(`${reviewer.name} back online`, {
          description: 'Available for review assignment and auto-balance.',
        });
      }
    } catch (err) {
      toast.error('Update failed', {
        description:
          err instanceof Error ? err.message : 'Unable to update OOO status.',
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
      };

      if (!res.ok) {
        toast.error('Auto-Balance failed', {
          description: data.error || `Server returned HTTP ${res.status}`,
        });
        return;
      }

      await Promise.all([refreshReviewers(), refreshWorkspaceCounts()]);
      bumpWorkspaceRevision();
      if (onMutated) {
        await onMutated();
      }

      const moved = data.movedCount ?? 0;
      toast.success(
        moved > 0
          ? `Reassigned ${moved} open review${moved === 1 ? '' : 's'}`
          : 'Queue is already balanced',
        {
          description:
            moved > 0
              ? 'Open work evenly distributed across online reviewers.'
              : 'Current assignments are already evenly distributed.',
        },
      );
    } catch (err) {
      toast.error('Auto-Balance error', {
        description:
          err instanceof Error ? err.message : 'Unable to balance queue.',
      });
    } finally {
      setBalancing(false);
    }
  };

  return (
    <Sheet open={teamDrawerOpen} onOpenChange={setTeamDrawerOpen}>
      <SheetContent width="sm">
        <SheetHeader>
          <SheetTitle>Team coverage &amp; OOO</SheetTitle>
          <SheetDescription>
            Toggle Out-of-Office to reroute open reviews immediately, or
            rebalance active workload across available reviewers.
          </SheetDescription>
        </SheetHeader>

        <SheetBody className="space-y-3">
          {reviewers.length === 0 ? (
            <div className="space-y-2.5">
              {Array.from({ length: 3 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-20 rounded-lg border border-line bg-canvas animate-pulse"
                />
              ))}
            </div>
          ) : (
            reviewers.map((rev) => {
              const ratio =
                rev.maxCapacity > 0
                  ? Math.min(
                      100,
                      Math.round(
                        (rev.activeAssignedCount / rev.maxCapacity) * 100,
                      ),
                    )
                  : 0;
              const barColor = rev.isOoo
                ? 'bg-line-strong'
                : ratio >= 90
                  ? 'bg-danger'
                  : ratio >= 70
                    ? 'bg-warning'
                    : 'bg-ink';

              return (
                <div
                  key={rev.id}
                  className={cn(
                    'rounded-lg border p-3.5 space-y-3 transition-colors duration-100',
                    rev.isOoo
                      ? 'border-warning-border bg-warning-bg/40'
                      : 'border-line bg-surface',
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="h-8 w-8 rounded-full bg-surface-active text-ink text-xs font-medium inline-flex items-center justify-center shrink-0">
                        {getInitials(rev.name)}
                      </span>
                      <div className="min-w-0">
                        <div className="text-[13.5px] font-medium text-ink truncate">
                          {rev.name}
                        </div>
                        <div className="text-xs text-ink-tertiary truncate">
                          {rev.role === 'LEGAL_APPROVER'
                            ? 'Legal Counsel'
                            : ACTOR_ROLE_LABELS[rev.role]}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 pt-0.5">
                      <span className="text-xs text-ink-tertiary">
                        {rev.isOoo ? 'OOO' : 'Online'}
                      </span>
                      <Switch
                        size="sm"
                        tone="warning"
                        checked={rev.isOoo}
                        disabled={togglingId === rev.id}
                        aria-label={`Out of office for ${rev.name}`}
                        onCheckedChange={(checked) =>
                          void handleToggleOoo(rev, checked)
                        }
                      />
                    </div>
                  </div>

                  {/* Quiet Active Load Meter */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      {rev.isOoo ? (
                        <StatusDot
                          tone="warning"
                          emphasis="semantic"
                          label="Out of office"
                        />
                      ) : (
                        <span className="text-ink-tertiary">Active load</span>
                      )}
                      <span className="text-ink-secondary font-medium tabular-nums">
                        {rev.activeAssignedCount} / {rev.maxCapacity}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-surface-subtle overflow-hidden">
                      <div
                        className={cn(
                          'h-full rounded-full transition-all duration-150',
                          barColor,
                        )}
                        style={{ width: `${ratio}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </SheetBody>

        <SheetFooter className="justify-between">
          <span className="text-xs text-ink-tertiary">
            Reroutes logged to audit trail
          </span>
          <Button
            variant="primary"
            size="sm"
            loading={balancing}
            onClick={() => void handleAutoBalance()}
          >
            <Scale className="h-3.5 w-3.5" aria-hidden="true" />
            Auto-Balance Queue
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
