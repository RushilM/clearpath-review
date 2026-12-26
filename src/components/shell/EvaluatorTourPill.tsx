'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronUp,
  Compass,
  RotateCcw,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { EVALUATOR_TOUR_STEPS, useWorkspace } from './WorkspaceProvider';

export function EvaluatorTourPill() {
  const pathname = usePathname();
  const {
    completedSteps,
    toggleStepDone,
    resetTourSteps,
    tourDismissed,
    setTourDismissed,
  } = useWorkspace();

  const [expanded, setExpanded] = React.useState(false);

  if (tourDismissed) return null;

  const totalSteps = EVALUATOR_TOUR_STEPS.length;
  const completedCount = EVALUATOR_TOUR_STEPS.filter((step) =>
    completedSteps.has(step.id),
  ).length;
  const progressPct = Math.round((completedCount / totalSteps) * 100);

  if (!expanded) {
    return (
      <div className="fixed bottom-4 right-4 z-40 no-print">
        <div className="inline-flex items-center rounded-full bg-white border border-[#E2E8F0] shadow-[0_8px_24px_rgba(15,23,42,0.10)] pl-3 pr-1.5 py-1.5 gap-2">
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="inline-flex items-center gap-2 text-xs font-medium text-[#0F172A] hover:text-[#2563EB] transition-colors cursor-pointer"
          >
            <Compass className="h-3.5 w-3.5 text-[#2563EB]" />
            <span>Demo Walkthrough</span>
            <span
              className={cn(
                'inline-flex items-center justify-center px-1.5 h-5 rounded-full font-mono text-[10.5px] font-semibold tabular-nums border',
                completedCount === totalSteps
                  ? 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]'
                  : 'bg-[#F1F5F9] text-[#334155] border-[#E2E8F0]',
              )}
            >
              {completedCount}/{totalSteps}
            </span>
            <ChevronUp className="h-3.5 w-3.5 text-[#64748B]" />
          </button>
          <span className="h-3.5 w-px bg-[#E2E8F0]" aria-hidden="true" />
          <button
            type="button"
            onClick={() => setTourDismissed(true)}
            aria-label="Dismiss Demo Walkthrough"
            title="Dismiss (re-open anytime from ⋯ menu)"
            className="h-5 w-5 rounded-full inline-flex items-center justify-center text-[#94A3B8] hover:text-[#0F172A] hover:bg-[#F1F5F9] transition-colors cursor-pointer"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <aside
      aria-label="Demo Walkthrough Checklist"
      className="fixed bottom-4 right-4 z-40 w-[356px] max-w-[calc(100vw-2rem)] bg-white border border-[#E2E8F0] rounded-lg shadow-[0_18px_40px_rgba(15,23,42,0.14)] overflow-hidden no-print"
    >
      {/* Header */}
      <div className="px-3.5 py-2.5 bg-[#F8FAFC] border-b border-[#E2E8F0]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Compass className="h-3.5 w-3.5 text-[#2563EB]" />
            <span className="text-xs font-semibold text-[#0F172A]">
              Demo Walkthrough
            </span>
            <span className="font-mono text-[11px] font-medium text-[#475569] tabular-nums">
              ({completedCount}/{totalSteps})
            </span>
          </div>
          <div className="flex items-center gap-1">
            {completedCount > 0 && (
              <button
                type="button"
                onClick={resetTourSteps}
                title="Reset checklist"
                className="h-6 px-1.5 rounded text-[11px] text-[#64748B] hover:text-[#0F172A] hover:bg-[#E2E8F0]/60 inline-flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setExpanded(false)}
              aria-label="Collapse Demo Walkthrough"
              className="h-6 w-6 rounded inline-flex items-center justify-center text-[#64748B] hover:text-[#0F172A] hover:bg-[#E2E8F0]/60 cursor-pointer"
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setTourDismissed(true)}
              aria-label="Dismiss Demo Walkthrough"
              className="h-6 w-6 rounded inline-flex items-center justify-center text-[#64748B] hover:text-[#0F172A] hover:bg-[#E2E8F0]/60 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="mt-2 h-1 w-full rounded-full bg-[#E2E8F0] overflow-hidden">
          <div
            className="h-full bg-[#059669] transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* 5 Clickable Milestone Steps */}
      <ul className="divide-y divide-[#F1F5F9]">
        {EVALUATOR_TOUR_STEPS.map((step) => {
          const isDone = completedSteps.has(step.id);
          const isCurrent = pathname === step.href;

          return (
            <li
              key={step.id}
              className={cn(
                'flex items-start gap-2.5 px-3.5 py-2.5 transition-colors',
                isCurrent ? 'bg-[#EFF6FF]/50' : 'hover:bg-[#F8FAFC]',
              )}
            >
              <button
                type="button"
                onClick={() => toggleStepDone(step.id)}
                aria-label={
                  isDone
                    ? `Mark "${step.title}" incomplete`
                    : `Mark "${step.title}" complete`
                }
                className={cn(
                  'mt-0.5 h-4 w-4 rounded-full border inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer',
                  isDone
                    ? 'bg-[#059669] border-[#059669] text-white'
                    : 'bg-white border-[#CBD5E1] hover:border-[#0F172A]',
                )}
              >
                {isDone && <Check className="h-2.5 w-2.5 stroke-[3]" />}
              </button>

              <Link
                href={step.href}
                className="flex-1 min-w-0 group"
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span
                    className={cn(
                      'text-xs font-medium leading-snug transition-colors',
                      isDone
                        ? 'text-[#64748B] line-through'
                        : 'text-[#0F172A] group-hover:text-[#2563EB]',
                    )}
                  >
                    <span className="font-mono text-[10.5px] text-[#94A3B8] mr-1 tabular-nums">
                      {step.order}.
                    </span>
                    {step.title}
                  </span>
                  <ArrowUpRight className="h-3.5 w-3.5 text-[#94A3B8] group-hover:text-[#2563EB] shrink-0" />
                </div>
                <p className="text-[11px] text-[#64748B] mt-0.5 leading-snug">
                  {step.description}
                </p>
              </Link>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
