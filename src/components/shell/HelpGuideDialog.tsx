'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Compass, Keyboard } from 'lucide-react';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  PERSONA_PROFILES,
  type WorkspacePersona,
  useWorkspace,
} from './WorkspaceProvider';

const SHORTCUTS = [
  { keys: ['⌘', 'K'], label: 'Open command menu' },
  { keys: ['?'], label: 'Open shortcuts & guide' },
  { keys: ['j', 'k'], label: 'Move selection down / up in inbox' },
  { keys: ['Enter'], label: 'Open selected item' },
  { keys: ['a'], label: 'Approve routine Tier-0 items' },
  { keys: ['Esc'], label: 'Close open dialog or panel' },
] as const;

interface RoleLauncherRow {
  role: WorkspacePersona;
  workflow: string;
  targetHref?: string;
}

const ROLE_LAUNCHER_ROWS: readonly RoleLauncherRow[] = [
  {
    role: 'COMPLIANCE_REVIEWER',
    workflow:
      'Review inbox, batch-approve routine ads, inspect v1→v2 changes, and update live rates.',
  },
  {
    role: 'LEGAL_APPROVER',
    workflow:
      'Evaluate escalated blockers, cloaked partner markup, RESPA steering, and legal overrides.',
  },
  {
    role: 'MARKETER',
    workflow:
      'Fix revision blockers, draft with live pre-flight checks, and import CSV or forwarded email.',
  },
  {
    role: 'AFFILIATE_OPS',
    workflow:
      'Re-scan drifted partner pages, send remediation notices, and share the Partner Portal.',
  },
];

export function HelpGuideDialog() {
  const router = useRouter();
  const { helpGuideOpen, setHelpGuideOpen, persona, setPersona } =
    useWorkspace();
  const [tab, setTab] = React.useState<'shortcuts' | 'explore'>('shortcuts');

  return (
    <Dialog open={helpGuideOpen} onOpenChange={setHelpGuideOpen}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Shortcuts &amp; guide</DialogTitle>
          <DialogDescription>
            Keyboard navigation and role workspaces across ClearPath Review.
          </DialogDescription>
        </DialogHeader>

        <DialogBody>
          <Tabs
            variant="pill"
            value={tab}
            onValueChange={(v) => setTab(v as 'shortcuts' | 'explore')}
          >
            <TabsList className="w-full grid grid-cols-2">
              <TabsTrigger value="shortcuts">
                <Keyboard className="h-3.5 w-3.5" />
                Shortcuts
              </TabsTrigger>
              <TabsTrigger value="explore">
                <Compass className="h-3.5 w-3.5" />
                Explore ClearPath
              </TabsTrigger>
            </TabsList>

            <TabsContent value="shortcuts" className="mt-4">
              <div className="divide-y divide-line-subtle border border-line rounded-lg overflow-hidden">
                {SHORTCUTS.map((item) => (
                  <div
                    key={item.label}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3 bg-surface"
                  >
                    <span className="text-[13px] text-ink-secondary">
                      {item.label}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      {item.keys.map((key) => (
                        <kbd
                          key={key}
                          className="inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded bg-canvas border border-line font-mono text-[11px] font-medium text-ink"
                        >
                          {key}
                        </kbd>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </TabsContent>

            <TabsContent value="explore" className="mt-4">
              <div className="divide-y divide-line-subtle border border-line rounded-lg overflow-hidden">
                {ROLE_LAUNCHER_ROWS.map((item) => {
                  const profile = PERSONA_PROFILES[item.role];
                  const isCurrent = persona === item.role;

                  return (
                    <button
                      key={item.role}
                      type="button"
                      onClick={() => {
                        setHelpGuideOpen(false);
                        if (item.targetHref) {
                          setPersona(item.role, { stayOnCurrentPage: true });
                          router.push(item.targetHref);
                        } else {
                          setPersona(item.role);
                        }
                      }}
                      className="w-full px-3.5 py-3 bg-surface hover:bg-canvas transition-colors duration-100 flex items-center justify-between gap-3 text-left cursor-pointer"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <span className="h-7 w-7 rounded-full bg-surface-active text-ink text-[11px] font-semibold flex items-center justify-center shrink-0 mt-0.5">
                          {profile.initials}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-[13px] font-medium text-ink">
                              {profile.actorName}
                            </span>
                            <span className="text-xs text-ink-tertiary">
                              {profile.title}
                            </span>
                            {isCurrent && (
                              <span className="text-[11px] text-ink-muted">
                                · Current
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-ink-secondary mt-0.5 leading-relaxed">
                            {item.workflow}
                          </p>
                        </div>
                      </div>
                      <ArrowRight
                        className="h-3.5 w-3.5 text-ink-muted shrink-0"
                        aria-hidden="true"
                      />
                    </button>
                  );
                })}
              </div>
            </TabsContent>
          </Tabs>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
