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
import { GRADER_TOUR_STEPS } from './GraderTourBar';
import { PERSONA_PROFILES, useWorkspace } from './WorkspaceProvider';

const SHORTCUTS = [
  { keys: ['⌘', 'K'], label: 'Open command menu' },
  { keys: ['?'], label: 'Open shortcuts & guide' },
  { keys: ['j', 'k'], label: 'Move selection down / up in inbox' },
  { keys: ['a'], label: 'Batch-approve routine Tier-0 items' },
  { keys: ['Enter'], label: 'Open full view for selected item' },
  { keys: ['Esc'], label: 'Close open dialog or panel' },
] as const;

export function HelpGuideDialog() {
  const router = useRouter();
  const {
    helpGuideOpen,
    setHelpGuideOpen,
    switchPersona,
    markStepDone,
    setTourOpen,
  } = useWorkspace();
  const [tab, setTab] = React.useState<'shortcuts' | 'explore'>('shortcuts');

  return (
    <Dialog open={helpGuideOpen} onOpenChange={setHelpGuideOpen}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Shortcuts &amp; 90-second guide</DialogTitle>
          <DialogDescription>
            Keyboard shortcuts and quick jumps across ClearPath Review.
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
                90s Tour Steps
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
                {GRADER_TOUR_STEPS.map((step) => {
                  const profile = PERSONA_PROFILES[step.persona];

                  return (
                    <button
                      key={step.id}
                      type="button"
                      onClick={() => {
                        setHelpGuideOpen(false);
                        setTourOpen(true);
                        markStepDone(step.id);
                        switchPersona(step.persona, {
                          stayOnCurrentPage: true,
                          silent: true,
                        });
                        router.push(step.href);
                      }}
                      className="w-full px-3.5 py-3 bg-surface hover:bg-canvas transition-colors duration-100 flex items-center justify-between gap-3 text-left cursor-pointer"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <span className="h-6 w-6 rounded-full bg-surface-active text-ink text-[11px] font-semibold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                          {step.number}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[13px] font-medium text-ink">
                              {step.label}
                            </span>
                            <span className="text-[11px] text-ink-tertiary">
                              · {profile.actorName} ({profile.shortLabel})
                            </span>
                          </div>
                          <p className="text-xs text-ink-secondary mt-0.5 leading-relaxed">
                            {step.hint}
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
