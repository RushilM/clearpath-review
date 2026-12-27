'use client';

import * as React from 'react';
import {
  Check,
  ChevronsUpDown,
  Compass,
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
    llmStatus,
    switchPersona,
    setTourOpen,
    setAiSettingsOpen,
    setHelpGuideOpen,
    resettingDemo,
    resetWorkspace,
  } = useWorkspace();

  const isAiActive =
    llmStatus.provider === 'OPENROUTER_SESSION_KEY' ||
    llmStatus.provider === 'SERVER_DEMO' ||
    llmStatus.mode === 'HYBRID_SERVER';

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          title={`Acting as ${personaProfile.actorName} (${personaProfile.fullLabel}) — click to switch role`}
          aria-label={`Acting as ${personaProfile.actorName} (${personaProfile.fullLabel}). Switch role or open settings`}
          className="h-7 px-2 rounded-md border border-line bg-canvas hover:bg-surface-hover hover:border-line-strong inline-flex items-center gap-1.5 text-xs transition-colors duration-100 cursor-pointer whitespace-nowrap shrink-0"
        >
          <span
            className={cn(
              'h-2 w-2 rounded-full shrink-0',
              personaProfile.dotColorClass,
            )}
            aria-hidden="true"
          />
          <span className="hidden lg:inline text-ink-tertiary whitespace-nowrap">
            Acting as:
          </span>
          <span className="font-medium text-ink whitespace-nowrap">
            {personaProfile.actorName}
          </span>
          <span className="hidden sm:inline text-ink-tertiary whitespace-nowrap">
            · {personaProfile.shortLabel}
          </span>
          <ChevronsUpDown
            className="h-3 w-3 text-ink-muted shrink-0"
            aria-hidden="true"
          />
        </button>
      </DropdownMenuTrigger>

      <DropdownMenuContent
        side="bottom"
        align="end"
        sideOffset={6}
        className="w-[300px]"
      >
        <DropdownMenuLabel className="flex items-center justify-between">
          <span>Switch acting role</span>
          <span className="text-ink-muted font-normal">4 perspectives</span>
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
                  switchPersona(role, { stayOnCurrentPage: true });
                }
              }}
              className={cn(
                'items-start py-2 gap-2.5',
                isCurrent && 'bg-surface-subtle',
              )}
            >
              <span className="h-6 w-6 rounded-full bg-surface-active text-ink text-[10.5px] font-semibold flex items-center justify-center shrink-0 mt-0.5 relative">
                {profile.initials}
                <span
                  className={cn(
                    'absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full ring-2 ring-surface',
                    profile.dotColorClass,
                  )}
                  aria-hidden="true"
                />
              </span>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-[12.5px] font-medium text-ink truncate">
                    {profile.actorName}
                  </span>
                  <span className="text-[11px] text-ink-tertiary shrink-0">
                    · {profile.shortLabel}
                  </span>
                  {isCurrent && (
                    <Check
                      className="h-3 w-3 text-ink shrink-0 ml-auto"
                      aria-hidden="true"
                    />
                  )}
                </div>
                <p className="text-[11px] text-ink-tertiary truncate leading-snug mt-0.5">
                  {profile.scopeSummary}
                </p>
              </div>
              {typeof count === 'number' && !isCurrent && (
                <span className="text-[11px] text-ink-tertiary tabular-nums shrink-0 mt-0.5">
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
          <span className="flex-1">AI Settings</span>
          {isAiActive && (
            <span
              className="h-1.5 w-1.5 rounded-full bg-success shrink-0"
              aria-label="AI active"
            />
          )}
        </DropdownMenuItem>

        <DropdownMenuItem onSelect={() => setTourOpen(true)}>
          <Compass
            className="h-3.5 w-3.5 text-ink-tertiary shrink-0"
            aria-hidden="true"
          />
          <span>Show Quick Tour</span>
        </DropdownMenuItem>

        <DropdownMenuItem onSelect={() => setHelpGuideOpen(true)}>
          <HelpCircle
            className="h-3.5 w-3.5 text-ink-tertiary shrink-0"
            aria-hidden="true"
          />
          <span>Keyboard Shortcuts</span>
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
            {resettingDemo ? 'Resetting Demo...' : 'Reset Demo Workspace'}
          </span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
