'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Command } from 'cmdk';
import {
  BarChart3,
  Compass,
  ExternalLink,
  FileSpreadsheet,
  Gavel,
  Globe,
  HelpCircle,
  Inbox,
  Mail,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import { CHANNEL_LABELS, PRODUCT_LABELS } from '@/lib/domain/enums';
import { cn } from '@/lib/utils';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { StatusDot, getAssetStatusDotTone } from '@/components/ui/status-dot';
import { GRADER_TOUR_STEPS } from './GraderTourBar';
import {
  PERSONA_PROFILES,
  WORKSPACE_PERSONAS,
  getPersonaBadgeCount,
  useWorkspace,
} from './WorkspaceProvider';

const ITEM_CLASS =
  'flex items-center justify-between gap-3 px-2.5 py-2 rounded-md text-[13px] text-ink cursor-pointer select-none transition-colors duration-100 data-[selected=true]:bg-surface-hover';

const GROUP_HEADING_CLASS =
  '[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-ink-tertiary';

export function CommandPalette() {
  const router = useRouter();
  const {
    persona,
    counts,
    workspaceAssets,
    commandPaletteOpen,
    setCommandPaletteOpen,
    switchPersona,
    setTourOpen,
    markStepDone,
    setAiSettingsOpen,
    setHelpGuideOpen,
    resettingDemo,
    resetWorkspace,
  } = useWorkspace();

  const runAndClose = React.useCallback(
    (action: () => void) => {
      setCommandPaletteOpen(false);
      action();
    },
    [setCommandPaletteOpen],
  );

  // Prioritize active/urgent assets at the top of the jump list
  const sortedAssets = React.useMemo(() => {
    const priority = (status: string) => {
      if (status === 'ESCALATED_LEGAL' || status === 'STALE_RATE_DRIFT')
        return 0;
      if (status === 'IN_REVIEW' || status === 'CHANGES_REQUESTED') return 1;
      if (status === 'EXPIRING_SOON' || status === 'EXPIRED') return 2;
      return 3;
    };
    return [...workspaceAssets].sort(
      (a, b) =>
        priority(a.status) - priority(b.status) ||
        a.assetCode.localeCompare(b.assetCode),
    );
  }, [workspaceAssets]);

  return (
    <Dialog open={commandPaletteOpen} onOpenChange={setCommandPaletteOpen}>
      <DialogContent
        position="top"
        showCloseButton={false}
        className="p-0 overflow-hidden max-w-[540px]"
      >
        <DialogTitle className="sr-only">Command menu</DialogTitle>
        <DialogDescription className="sr-only">
          Switch acting role, jump to a tour step or asset, or run workspace
          actions.
        </DialogDescription>

        <Command className="flex flex-col w-full bg-surface text-ink">
          {/* Search input */}
          <div className="flex items-center gap-2.5 px-3.5 h-11 border-b border-line-subtle">
            <Search
              className="h-4 w-4 text-ink-muted shrink-0"
              aria-hidden="true"
            />
            <Command.Input
              autoFocus
              placeholder="Jump to a page, campaign, tour step, or role..."
              className="flex-1 bg-transparent text-[13.5px] text-ink placeholder:text-ink-muted focus:outline-none"
            />
            <kbd className="px-1.5 py-0.5 rounded bg-surface-subtle border border-line font-mono text-[10.5px] text-ink-tertiary">
              Esc
            </kbd>
          </div>

          <Command.List className="max-h-[420px] overflow-y-auto p-1.5 space-y-1">
            <Command.Empty className="py-8 text-center text-xs text-ink-tertiary">
              No matching commands or assets.
            </Command.Empty>

            {/* 1. 90-Second Grader Tour */}
            <Command.Group
              heading="90-second tour"
              className={GROUP_HEADING_CLASS}
            >
              {GRADER_TOUR_STEPS.map((step) => (
                <Command.Item
                  key={step.id}
                  value={`tour step ${step.number} ${step.label} ${step.hint}`}
                  onSelect={() =>
                    runAndClose(() => {
                      setTourOpen(true);
                      markStepDone(step.id);
                      switchPersona(step.persona, {
                        stayOnCurrentPage: true,
                        silent: true,
                      });
                      router.push(step.href);
                    })
                  }
                  className={ITEM_CLASS}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="h-5 w-5 rounded-full bg-surface-active text-ink text-[10.5px] font-semibold flex items-center justify-center shrink-0 tabular-nums">
                      {step.number}
                    </span>
                    <span className="font-medium text-ink truncate">
                      {step.label}
                    </span>
                  </div>
                  <span className="text-[11px] text-ink-tertiary shrink-0">
                    {PERSONA_PROFILES[step.persona].shortLabel}
                  </span>
                </Command.Item>
              ))}
            </Command.Group>

            {/* 2. Switch Acting Role */}
            <Command.Group
              heading="Switch acting role"
              className={cn(
                GROUP_HEADING_CLASS,
                'pt-1 border-t border-line-subtle',
              )}
            >
              {WORKSPACE_PERSONAS.map((role) => {
                const profile = PERSONA_PROFILES[role];
                const isCurrent = role === persona;
                const count = getPersonaBadgeCount(role, counts);

                return (
                  <Command.Item
                    key={role}
                    value={`switch role acting as ${profile.actorName} ${profile.fullLabel} ${profile.scopeSummary}`}
                    onSelect={() =>
                      runAndClose(() => {
                        switchPersona(role, { stayOnCurrentPage: true });
                      })
                    }
                    className={ITEM_CLASS}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="h-6 w-6 rounded-full bg-surface-active text-ink text-[10.5px] font-semibold flex items-center justify-center shrink-0">
                        {profile.initials}
                      </span>
                      <div className="min-w-0">
                        <span className="font-medium text-ink">
                          {profile.actorName}
                        </span>
                        <span className="text-ink-tertiary ml-1.5 text-xs">
                          {profile.fullLabel}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {isCurrent && (
                        <span className="text-[11px] text-ink-tertiary">
                          Active
                        </span>
                      )}
                      {typeof count === 'number' && (
                        <span className="text-xs text-ink-tertiary tabular-nums">
                          {count}
                        </span>
                      )}
                    </div>
                  </Command.Item>
                );
              })}
            </Command.Group>

            {/* 3. Jump to Active Assets */}
            {sortedAssets.length > 0 && (
              <Command.Group
                heading="Jump to active assets"
                className={cn(
                  GROUP_HEADING_CLASS,
                  'pt-1 border-t border-line-subtle',
                )}
              >
                {sortedAssets.map((asset) => (
                  <Command.Item
                    key={asset.id}
                    value={`${asset.assetCode} ${asset.title} ${PRODUCT_LABELS[asset.product]} ${CHANNEL_LABELS[asset.channel]} ${asset.affiliatePartnerName ?? ''}`}
                    onSelect={() =>
                      runAndClose(() => {
                        router.push(`/assets/${encodeURIComponent(asset.id)}`);
                      })
                    }
                    className={ITEM_CLASS}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <StatusDot tone={getAssetStatusDotTone(asset.status)} />
                      <div className="min-w-0 truncate">
                        <span className="font-medium text-ink">
                          {asset.title}
                        </span>
                        <span className="text-ink-tertiary text-xs ml-2">
                          {PRODUCT_LABELS[asset.product]} ·{' '}
                          {CHANNEL_LABELS[asset.channel]}
                        </span>
                      </div>
                    </div>
                    <span className="text-[11.5px] text-ink-tertiary tabular-nums shrink-0">
                      {asset.assetCode}
                    </span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {/* 4. Navigation & Actions */}
            <Command.Group
              heading="Navigation & actions"
              className={cn(
                GROUP_HEADING_CLASS,
                'pt-1 border-t border-line-subtle',
              )}
            >
              <Command.Item
                value="Inbox Compliance Queue Legal Escalations"
                onSelect={() => runAndClose(() => router.push('/queue'))}
                className={ITEM_CLASS}
              >
                <span className="flex items-center gap-2.5">
                  <Inbox className="h-3.5 w-3.5 text-ink-tertiary" />
                  <span>Inbox</span>
                </span>
                <span className="text-[11.5px] text-ink-tertiary">/queue</span>
              </Command.Item>

              <Command.Item
                value="New Campaign Pre-Flight Studio Submit Draft"
                onSelect={() => runAndClose(() => router.push('/submit'))}
                className={ITEM_CLASS}
              >
                <span className="flex items-center gap-2.5">
                  <Plus className="h-3.5 w-3.5 text-ink-tertiary" />
                  <span>New Campaign (Pre-Flight Studio)</span>
                </span>
                <span className="text-[11.5px] text-ink-tertiary">
                  /submit
                </span>
              </Command.Item>

              <Command.Item
                value="Import Spreadsheet CSV Legacy Tracker Excel"
                onSelect={() =>
                  runAndClose(() => router.push('/submit?import=csv'))
                }
                className={ITEM_CLASS}
              >
                <span className="flex items-center gap-2.5">
                  <FileSpreadsheet className="h-3.5 w-3.5 text-ink-tertiary" />
                  <span>Import Spreadsheet (CSV)</span>
                </span>
                <span className="text-[11.5px] text-ink-tertiary">
                  /submit
                </span>
              </Command.Item>

              <Command.Item
                value="Paste Forwarded Email Intake"
                onSelect={() =>
                  runAndClose(() => router.push('/submit?import=email'))
                }
                className={ITEM_CLASS}
              >
                <span className="flex items-center gap-2.5">
                  <Mail className="h-3.5 w-3.5 text-ink-tertiary" />
                  <span>Paste Forwarded Email</span>
                </span>
                <span className="text-[11.5px] text-ink-tertiary">
                  /submit
                </span>
              </Command.Item>

              <Command.Item
                value="Affiliates Partners Drift Monitor Expirations"
                onSelect={() => runAndClose(() => router.push('/affiliates'))}
                className={ITEM_CLASS}
              >
                <span className="flex items-center gap-2.5">
                  <Globe className="h-3.5 w-3.5 text-ink-tertiary" />
                  <span>Affiliates &amp; Drift Monitor</span>
                </span>
                <span className="text-[11.5px] text-ink-tertiary">
                  /affiliates
                </span>
              </Command.Item>

              <Command.Item
                value="Rates Policy Live Rate Card Blast Radius APR Rulebook Disclosures"
                onSelect={() =>
                  runAndClose(() => router.push('/policy?tab=rates'))
                }
                className={ITEM_CLASS}
              >
                <span className="flex items-center gap-2.5">
                  <Gavel className="h-3.5 w-3.5 text-ink-tertiary" />
                  <span>Rates &amp; Policy (Live Rate Card)</span>
                </span>
                <span className="text-[11.5px] text-ink-tertiary">
                  /policy
                </span>
              </Command.Item>

              <Command.Item
                value="Reports Audit Trail Throughput Analytics JSON Export"
                onSelect={() => runAndClose(() => router.push('/analytics'))}
                className={ITEM_CLASS}
              >
                <span className="flex items-center gap-2.5">
                  <BarChart3 className="h-3.5 w-3.5 text-ink-tertiary" />
                  <span>Reports &amp; Audit Trail</span>
                </span>
                <span className="text-[11.5px] text-ink-tertiary">
                  /analytics
                </span>
              </Command.Item>

              <Command.Item
                value="Open Partner Portal FastLoansReview.io external link"
                onSelect={() =>
                  runAndClose(() => {
                    window.open(
                      '/partner/tok_fastloans_demo',
                      '_blank',
                      'noopener,noreferrer',
                    );
                  })
                }
                className={ITEM_CLASS}
              >
                <span className="flex items-center gap-2.5">
                  <ExternalLink className="h-3.5 w-3.5 text-ink-tertiary" />
                  <span>Open Partner Portal (FastLoansReview.io)</span>
                </span>
                <span className="text-[11.5px] text-ink-tertiary">
                  External
                </span>
              </Command.Item>

              <Command.Item
                value="Show 90-Second Grader Tour"
                onSelect={() => runAndClose(() => setTourOpen(true))}
                className={ITEM_CLASS}
              >
                <span className="flex items-center gap-2.5">
                  <Compass className="h-3.5 w-3.5 text-ink-tertiary" />
                  <span>Show 90s Grader Tour</span>
                </span>
              </Command.Item>

              <Command.Item
                value="AI Engine Settings BYOK OpenRouter Model"
                onSelect={() => runAndClose(() => setAiSettingsOpen(true))}
                className={ITEM_CLASS}
              >
                <span className="flex items-center gap-2.5">
                  <SlidersHorizontal className="h-3.5 w-3.5 text-ink-tertiary" />
                  <span>AI Engine Settings</span>
                </span>
              </Command.Item>

              <Command.Item
                value="Shortcuts Guide Help"
                onSelect={() => runAndClose(() => setHelpGuideOpen(true))}
                className={ITEM_CLASS}
              >
                <span className="flex items-center gap-2.5">
                  <HelpCircle className="h-3.5 w-3.5 text-ink-tertiary" />
                  <span>Shortcuts &amp; Guide</span>
                </span>
                <kbd className="font-mono text-[10.5px] text-ink-tertiary">
                  ?
                </kbd>
              </Command.Item>

              <Command.Item
                value="Reset Demo Workspace Restore Seed Data"
                disabled={resettingDemo}
                onSelect={() =>
                  runAndClose(() => {
                    void resetWorkspace();
                  })
                }
                className={ITEM_CLASS}
              >
                <span className="flex items-center gap-2.5">
                  <RotateCcw className="h-3.5 w-3.5 text-ink-tertiary" />
                  <span>Reset Demo Workspace</span>
                </span>
              </Command.Item>
            </Command.Group>
          </Command.List>

          {/* Subtle keyboard hint footer */}
          <div className="px-3.5 py-2 border-t border-line-subtle bg-canvas flex items-center justify-between text-[11px] text-ink-tertiary">
            <span>ClearPath Review</span>
            <div className="flex items-center gap-3">
              <span>↑↓ Navigate</span>
              <span>↵ Select</span>
              <span>Esc Close</span>
            </div>
          </div>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
