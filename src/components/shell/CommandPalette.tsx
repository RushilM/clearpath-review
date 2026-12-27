'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Command } from 'cmdk';
import {
  ExternalLink,
  FileCheck2,
  FileSpreadsheet,
  HelpCircle,
  Kanban,
  Mail,
  Percent,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Users,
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
    setPersona,
    setAiSettingsOpen,
    setHelpGuideOpen,
    setTeamDrawerOpen,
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
      if (status === 'ESCALATED_LEGAL' || status === 'STALE_RATE_DRIFT') return 0;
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
          Switch perspectives, jump to active assets, or trigger workspace actions.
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
              placeholder="Switch role, jump to a campaign, or run an action..."
              className="flex-1 bg-transparent text-[13.5px] text-ink placeholder:text-ink-muted focus:outline-none"
            />
            <kbd className="px-1.5 py-0.5 rounded bg-surface-subtle border border-line font-mono text-[10.5px] text-ink-tertiary">
              Esc
            </kbd>
          </div>

          <Command.List className="max-h-[400px] overflow-y-auto p-1.5 space-y-1">
            <Command.Empty className="py-8 text-center text-xs text-ink-tertiary">
              No matching commands or assets.
            </Command.Empty>

            {/* 1. Switch Perspective */}
            <Command.Group
              heading="Switch perspective"
              className={GROUP_HEADING_CLASS}
            >
              {WORKSPACE_PERSONAS.map((role) => {
                const profile = PERSONA_PROFILES[role];
                const isCurrent = role === persona;
                const count = getPersonaBadgeCount(role, counts);

                return (
                  <Command.Item
                    key={role}
                    value={`switch perspective ${profile.actorName} ${profile.fullLabel} ${profile.scopeSummary}`}
                    onSelect={() =>
                      runAndClose(() => {
                        setPersona(role);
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

            {/* 2. Jump to Active Assets */}
            {sortedAssets.length > 0 && (
              <Command.Group
                heading="Jump to active assets"
                className={cn(GROUP_HEADING_CLASS, 'pt-1 border-t border-line-subtle')}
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

            {/* 3. Actions */}
            <Command.Group
              heading="Actions"
              className={cn(GROUP_HEADING_CLASS, 'pt-1 border-t border-line-subtle')}
            >
              <Command.Item
                value="Pipeline Board Kanban Supervisor All Requests Tracker"
                onSelect={() => runAndClose(() => router.push('/board'))}
                className={ITEM_CLASS}
              >
                <span className="flex items-center gap-2.5">
                  <Kanban className="h-3.5 w-3.5 text-ink-tertiary" />
                  <span>Pipeline Board (All Requests)</span>
                </span>
                <span className="text-[11.5px] text-ink-tertiary">/board</span>
              </Command.Item>

              <Command.Item
                value="Update Live Rate Card Blast Radius APR"
                onSelect={() => runAndClose(() => router.push('/rates'))}
                className={ITEM_CLASS}
              >
                <span className="flex items-center gap-2.5">
                  <Percent className="h-3.5 w-3.5 text-ink-tertiary" />
                  <span>Update Live Rate Card</span>
                </span>
                <span className="text-[11.5px] text-ink-tertiary">/rates</span>
              </Command.Item>

              <Command.Item
                value="Team Coverage OOO Auto Balance Reviewers"
                onSelect={() =>
                  runAndClose(() => {
                    if (persona !== 'COMPLIANCE_REVIEWER') {
                      setPersona('COMPLIANCE_REVIEWER', { silent: true });
                    } else {
                      router.push('/queue');
                    }
                    setTeamDrawerOpen(true);
                  })
                }
                className={ITEM_CLASS}
              >
                <span className="flex items-center gap-2.5">
                  <Users className="h-3.5 w-3.5 text-ink-tertiary" />
                  <span>Team Coverage &amp; OOO</span>
                </span>
                <span className="text-[11.5px] text-ink-tertiary">Drawer</span>
              </Command.Item>

              <Command.Item
                value="Import Spreadsheet CSV Legacy Tracker"
                onSelect={() =>
                  runAndClose(() => router.push('/submit?import=csv'))
                }
                className={ITEM_CLASS}
              >
                <span className="flex items-center gap-2.5">
                  <FileSpreadsheet className="h-3.5 w-3.5 text-ink-tertiary" />
                  <span>Import CSV</span>
                </span>
                <span className="text-[11.5px] text-ink-tertiary">/submit</span>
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
                  <span>Forwarded Email</span>
                </span>
                <span className="text-[11.5px] text-ink-tertiary">/submit</span>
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
                value="AI Engine Settings OpenRouter OAuth Model"
                onSelect={() => runAndClose(() => setAiSettingsOpen(true))}
                className={ITEM_CLASS}
              >
                <span className="flex items-center gap-2.5">
                  <SlidersHorizontal className="h-3.5 w-3.5 text-ink-tertiary" />
                  <span>AI Engine Settings</span>
                </span>
              </Command.Item>

              <Command.Item
                value="Audit Certificate Examiner Print Reg N Z B"
                onSelect={() =>
                  runAndClose(() => router.push('/audit/certificate'))
                }
                className={ITEM_CLASS}
              >
                <span className="flex items-center gap-2.5">
                  <FileCheck2 className="h-3.5 w-3.5 text-ink-tertiary" />
                  <span>Audit Certificate</span>
                </span>
                <span className="text-[11.5px] text-ink-tertiary">Print</span>
              </Command.Item>

              <Command.Item
                value="Shortcuts Guide Help Explore ClearPath"
                onSelect={() => runAndClose(() => setHelpGuideOpen(true))}
                className={ITEM_CLASS}
              >
                <span className="flex items-center gap-2.5">
                  <HelpCircle className="h-3.5 w-3.5 text-ink-tertiary" />
                  <span>Shortcuts &amp; Guide</span>
                </span>
                <kbd className="font-mono text-[10.5px] text-ink-tertiary">?</kbd>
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
                  <span>Reset Demo</span>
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
