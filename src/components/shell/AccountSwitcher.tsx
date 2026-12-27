'use client';

import * as React from 'react';
import {
  Check,
  ChevronsUpDown,
  HelpCircle,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  PERSONA_PROFILES,
  WORKSPACE_PERSONAS,
  getPersonaBadgeCount,
  useWorkspace,
} from './WorkspaceProvider';

export function AccountSwitcher() {
  const {
    persona,
    personaProfile,
    counts,
    setPersona,
    setAiSettingsOpen,
    setHelpGuideOpen,
    resettingDemo,
    resetWorkspace,
  } = useWorkspace();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Switch perspective or workspace settings"
          className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-md hover:bg-surface-hover transition-colors duration-100 text-left cursor-pointer"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="h-7 w-7 rounded-full bg-surface-active text-ink text-[11px] font-semibold flex items-center justify-center shrink-0">
              {personaProfile.initials}
            </span>
            <div className="flex flex-col min-w-0">
              <span className="text-[13px] font-medium text-ink leading-tight truncate">
                {personaProfile.actorName}
              </span>
              <span className="text-[11.5px] text-ink-tertiary leading-tight truncate mt-0.5">
                {personaProfile.title}
              </span>
            </div>
          </div>
          <ChevronsUpDown
            className="h-3.5 w-3.5 text-ink-muted shrink-0"
            aria-hidden="true"
          />
        </button>
      </DropdownMenuTrigger>

      <DropdownMenuContent
        side="top"
        align="start"
        sideOffset={8}
        className="w-[276px]"
      >
        <DropdownMenuLabel className="flex items-center justify-between">
          <span>Switch perspective</span>
          <span className="text-ink-muted font-normal">4 roles</span>
        </DropdownMenuLabel>

        {WORKSPACE_PERSONAS.map((role) => {
          const profile = PERSONA_PROFILES[role];
          const isCurrent = role === persona;
          const count = getPersonaBadgeCount(role, counts);

          return (
            <DropdownMenuItem
              key={role}
              onSelect={() => {
                if (!isCurrent) {
                  setPersona(role);
                }
              }}
              className={cn(
                'items-start py-2 gap-2.5',
                isCurrent && 'bg-surface-subtle',
              )}
            >
              <span className="h-6 w-6 rounded-full bg-surface-active text-ink text-[10.5px] font-semibold flex items-center justify-center shrink-0 mt-0.5">
                {profile.initials}
              </span>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-[12.5px] font-medium text-ink truncate">
                    {profile.actorName}
                  </span>
                  {isCurrent && (
                    <Check
                      className="h-3 w-3 text-ink-secondary shrink-0"
                      aria-hidden="true"
                    />
                  )}
                </div>
                <p className="text-[11px] text-ink-tertiary truncate leading-snug">
                  {profile.scopeSummary}
                </p>
              </div>
              {typeof count === 'number' && (
                <span className="text-[11.5px] text-ink-tertiary tabular-nums shrink-0 mt-0.5">
                  {count}
                </span>
              )}
            </DropdownMenuItem>
          );
        })}

        <DropdownMenuSeparator />

        <DropdownMenuItem onSelect={() => setAiSettingsOpen(true)}>
          <SlidersHorizontal
            className="h-3.5 w-3.5 text-ink-tertiary shrink-0"
            aria-hidden="true"
          />
          <span>AI Engine Settings</span>
        </DropdownMenuItem>

        <DropdownMenuItem onSelect={() => setHelpGuideOpen(true)}>
          <HelpCircle
            className="h-3.5 w-3.5 text-ink-tertiary shrink-0"
            aria-hidden="true"
          />
          <span>Shortcuts &amp; Guide</span>
          <DropdownMenuShortcut>?</DropdownMenuShortcut>
        </DropdownMenuItem>

        <DropdownMenuItem
          disabled={resettingDemo}
          onSelect={() => {
            void resetWorkspace();
          }}
        >
          <RotateCcw
            className={cn(
              'h-3.5 w-3.5 text-ink-tertiary shrink-0',
              resettingDemo && 'animate-spin',
            )}
            aria-hidden="true"
          />
          <span>
            {resettingDemo ? 'Resetting Demo Workspace...' : 'Reset Demo Workspace'}
          </span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
