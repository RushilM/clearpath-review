'use client';

import * as React from 'react';
import { Globe, PenLine, Scale, ShieldCheck } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  PERSONA_PROFILES,
  WORKSPACE_PERSONAS,
  useWorkspace,
  type WorkspacePersona,
} from './WorkspaceProvider';

const PERSONA_ICONS: Record<
  WorkspacePersona,
  React.ComponentType<{ className?: string }>
> = {
  COMPLIANCE_REVIEWER: ShieldCheck,
  LEGAL_APPROVER: Scale,
  MARKETER: PenLine,
  AFFILIATE_OPS: Globe,
};

const ACTIVE_ICON_COLOR: Record<WorkspacePersona, string> = {
  COMPLIANCE_REVIEWER: 'text-[#2563EB]',
  LEGAL_APPROVER: 'text-[#DC2626]',
  MARKETER: 'text-[#059669]',
  AFFILIATE_OPS: 'text-[#D97706]',
};

export function PersonaSwitcher({ className }: { className?: string }) {
  const { persona, setPersona } = useWorkspace();

  return (
    <div
      role="radiogroup"
      aria-label="Active workspace persona"
      className={cn(
        'inline-flex items-center p-0.5 rounded-md bg-[#F1F5F9] border border-[#E2E8F0] gap-0.5',
        className,
      )}
    >
      {WORKSPACE_PERSONAS.map((role) => {
        const profile = PERSONA_PROFILES[role];
        const Icon = PERSONA_ICONS[role];
        const isActive = persona === role;

        return (
          <button
            key={role}
            type="button"
            role="radio"
            aria-checked={isActive}
            title={`${profile.fullLabel} — ${profile.actorName} (${profile.title})`}
            onClick={() => setPersona(role)}
            className={cn(
              'inline-flex items-center gap-1.5 h-7 px-2 rounded-[5px] text-[11.5px] font-medium whitespace-nowrap transition-all cursor-pointer select-none',
              isActive
                ? 'bg-white text-[#0F172A] shadow-[0_1px_2px_rgba(15,23,42,0.08)] ring-1 ring-[#E2E8F0]/80'
                : 'text-[#64748B] hover:text-[#0F172A]',
            )}
          >
            <Icon
              className={cn(
                'h-3.5 w-3.5 shrink-0',
                isActive ? ACTIVE_ICON_COLOR[role] : 'text-[#94A3B8]',
              )}
              aria-hidden="true"
            />
            <span className="hidden sm:inline">{profile.shortLabel}</span>
          </button>
        );
      })}
    </div>
  );
}
