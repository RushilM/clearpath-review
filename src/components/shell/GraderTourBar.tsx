'use client';

import * as React from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { ArrowRight, Check, Compass, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { type WorkspacePersona, useWorkspace } from './WorkspaceProvider';

export interface GraderTourStep {
  id: string;
  number: number;
  label: string;
  href: string;
  persona: WorkspacePersona;
  hint: string;
}

export const GRADER_TOUR_STEPS: readonly GraderTourStep[] = [
  {
    id: 'velocity',
    number: 1,
    label: 'Velocity & Diff',
    href: '/queue?asset=CP-2026-003',
    persona: 'COMPLIANCE_REVIEWER',
    hint: 'Batch-approve Tier-0 ads & inspect v1→v2 paragraph diff',
  },
  {
    id: 'rate-cascade',
    number: 2,
    label: 'Rate Cascade',
    href: '/policy?tab=rates',
    persona: 'COMPLIANCE_REVIEWER',
    hint: 'Bump APR 7.49% → 7.99% to flag stale ads & sync disclosures',
  },
  {
    id: 'promptarmor',
    number: 3,
    label: 'PromptArmor AI',
    href: '/queue?asset=CP-2026-004&view=legal',
    persona: 'LEGAL_APPROVER',
    hint: 'Inspect cloaked HTML & SYSTEM OVERRIDE prompt-injection defense',
  },
  {
    id: 'preflight',
    number: 4,
    label: 'Shift-Left Intake',
    href: '/submit',
    persona: 'MARKETER',
    hint: 'Run live pre-flight, Excel CSV/Email import, or novel copy',
  },
  {
    id: 'affiliate-loop',
    number: 5,
    label: 'Affiliate Loop',
    href: '/affiliates?partner=AFF-RATEPULSE',
    persona: 'AFFILIATE_OPS',
    hint: 'Inspect live drift & open self-serve Partner Correction Portal',
  },
] as const;

function resolveActiveStepIndex(
  pathname: string,
  searchParams: URLSearchParams,
): number {
  const asset = searchParams.get('asset');
  const view = searchParams.get('view');
  const tab = searchParams.get('tab');

  if (pathname.startsWith('/queue')) {
    if (asset === 'CP-2026-004' || view === 'legal') return 2;
    return 0;
  }
  if (pathname.startsWith('/policy')) {
    if (!tab || tab === 'rates') return 1;
    return 1;
  }
  if (pathname.startsWith('/submit')) return 3;
  if (pathname.startsWith('/affiliates')) return 4;
  return -1;
}

function GraderTourBarInner() {
  const pathname = usePathname() ?? '/queue';
  const searchParams = useSearchParams();
  const router = useRouter();
  const {
    tourOpen,
    setTourOpen,
    completedTourSteps,
    markStepDone,
    switchPersona,
  } = useWorkspace();

  const activeIdx = resolveActiveStepIndex(pathname, searchParams);

  const navigateToStep = React.useCallback(
    (step: GraderTourStep) => {
      markStepDone(step.id);
      switchPersona(step.persona, { stayOnCurrentPage: true, silent: true });
      router.push(step.href);
    },
    [markStepDone, switchPersona, router],
  );

  // Mark step visited automatically when landing on a matching route
  React.useEffect(() => {
    if (!tourOpen || activeIdx < 0) return;
    const step = GRADER_TOUR_STEPS[activeIdx];
    if (step) {
      markStepDone(step.id);
    }
  }, [tourOpen, activeIdx, markStepDone]);

  if (!tourOpen) return null;

  const nextIdx =
    activeIdx >= 0 ? (activeIdx + 1) % GRADER_TOUR_STEPS.length : 0;
  const nextStep = GRADER_TOUR_STEPS[nextIdx];
  const activeStep = activeIdx >= 0 ? GRADER_TOUR_STEPS[activeIdx] : null;

  return (
    <div
      role="region"
      aria-label="90-second self-guided demo tour"
      className="h-10 sticky top-12 z-20 bg-canvas border-b border-line px-4 lg:px-6 flex items-center justify-between gap-3 shrink-0"
    >
      <div className="flex items-center gap-2 min-w-0 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-ink whitespace-nowrap shrink-0 pr-1">
          <Compass
            className="h-3.5 w-3.5 text-ink-tertiary shrink-0"
            aria-hidden="true"
          />
          <span>90s Tour</span>
        </span>

        <nav aria-label="Demo tour steps" className="flex items-center gap-1">
          {GRADER_TOUR_STEPS.map((step, idx) => {
            const isActive = idx === activeIdx;
            const isDone = completedTourSteps.includes(step.id);

            return (
              <button
                key={step.id}
                type="button"
                title={step.hint}
                aria-current={isActive ? 'step' : undefined}
                onClick={() => navigateToStep(step)}
                className={cn(
                  'h-7 px-2 rounded-md text-[11.5px] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 border transition-colors duration-100 cursor-pointer',
                  isActive
                    ? 'bg-surface border-line-strong text-ink font-medium'
                    : 'bg-transparent border-transparent text-ink-secondary hover:bg-surface hover:border-line hover:text-ink',
                )}
              >
                <span
                  className={cn(
                    'h-4 w-4 rounded-full inline-flex items-center justify-center text-[10px] font-semibold tabular-nums shrink-0',
                    isActive
                      ? 'bg-primary text-surface'
                      : isDone
                        ? 'bg-success-bg text-success-text border border-success-border'
                        : 'bg-surface-active text-ink-secondary',
                  )}
                >
                  {isDone && !isActive ? (
                    <Check className="h-2.5 w-2.5" aria-hidden="true" />
                  ) : (
                    step.number
                  )}
                </span>
                <span>{step.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {activeStep && (
          <span className="hidden 2xl:inline text-[11.5px] text-ink-tertiary truncate max-w-[260px]">
            {activeStep.hint}
          </span>
        )}

        <button
          type="button"
          onClick={() => navigateToStep(nextStep)}
          className="h-6 px-2 rounded-md border border-line bg-surface hover:bg-surface-hover hover:border-line-strong text-[11.5px] font-medium text-ink inline-flex items-center gap-1 whitespace-nowrap transition-colors duration-100 cursor-pointer"
        >
          <span>{activeIdx === GRADER_TOUR_STEPS.length - 1 ? 'Restart' : 'Next'}</span>
          <ArrowRight className="h-3 w-3 text-ink-tertiary" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => setTourOpen(false)}
          aria-label="Dismiss 90-second tour bar"
          className="h-6 w-6 rounded-md inline-flex items-center justify-center text-ink-muted hover:text-ink hover:bg-surface-hover transition-colors duration-100 cursor-pointer"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

export function GraderTourBar() {
  return (
    <React.Suspense fallback={null}>
      <GraderTourBarInner />
    </React.Suspense>
  );
}
