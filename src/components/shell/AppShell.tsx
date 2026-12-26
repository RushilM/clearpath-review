'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Archive,
  BarChart3,
  BookOpenCheck,
  ChevronRight,
  Compass,
  FileCheck2,
  FilePlus2,
  Inbox,
  Keyboard,
  Menu,
  MoreHorizontal,
  Plus,
  Radar,
  RotateCcw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { CLEARPATH_ENTITY } from '@/lib/domain/enums';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { EvaluatorTourPill } from './EvaluatorTourPill';
import { LlmStatusPopover } from './LlmStatusPopover';
import { PersonaSwitcher } from './PersonaSwitcher';
import { useWorkspace } from './WorkspaceProvider';

interface NavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  matchPrefix: string[];
  badgeKey?: 'queue' | 'drift';
}

const NAV_ITEMS: readonly NavItem[] = [
  {
    label: 'Review Queue',
    href: '/queue',
    icon: Inbox,
    matchPrefix: ['/queue', '/assets'],
    badgeKey: 'queue',
  },
  {
    label: 'New / Pre-Flight',
    href: '/submit',
    icon: FilePlus2,
    matchPrefix: ['/submit'],
  },
  {
    label: 'Affiliates & Drift',
    href: '/affiliates',
    icon: Radar,
    matchPrefix: ['/affiliates'],
    badgeKey: 'drift',
  },
  {
    label: 'Policy & Truth',
    href: '/policy',
    icon: BookOpenCheck,
    matchPrefix: ['/policy'],
  },
  {
    label: 'Throughput & Audit',
    href: '/analytics',
    icon: BarChart3,
    matchPrefix: ['/analytics'],
  },
];

interface BreadcrumbSegment {
  label: string;
  href?: string;
  mono?: boolean;
}

function getBreadcrumbs(pathname: string | null): BreadcrumbSegment[] {
  if (!pathname || pathname === '/' || pathname.startsWith('/queue')) {
    return [{ label: 'Review Queue' }];
  }
  if (pathname.startsWith('/assets/')) {
    const rawId = decodeURIComponent(pathname.replace('/assets/', '').split('/')[0] || '');
    return [
      { label: 'Review Queue', href: '/queue' },
      { label: rawId || 'Asset Workbench', mono: true },
    ];
  }
  if (pathname.startsWith('/submit')) {
    return [{ label: 'New / Pre-Flight' }];
  }
  if (pathname.startsWith('/affiliates')) {
    return [{ label: 'Affiliates & Drift' }];
  }
  if (pathname.startsWith('/policy')) {
    return [{ label: 'Policy & Truth' }];
  }
  if (pathname.startsWith('/analytics')) {
    return [{ label: 'Throughput & Audit' }];
  }
  return [{ label: 'Workspace' }];
}

const KEYBOARD_SHORTCUT_GROUPS = [
  {
    group: 'Review Queue (/queue)',
    items: [
      { keys: ['j', 'k'], description: 'Move focus down / up across queue rows' },
      { keys: ['Enter'], description: 'Open focused asset in Redline Workbench' },
      { keys: ['x'], description: 'Toggle selection checkbox on focused row' },
      { keys: ['a'], description: 'Batch-approve selected Tier-0 Fast-Track items' },
    ],
  },
  {
    group: 'Redline Workbench (/assets/[id])',
    items: [
      { keys: ['Esc'], description: 'Return to Review Queue (or close open modal)' },
      { keys: ['j', 'k'], description: 'Step to Next / Previous asset in queue' },
    ],
  },
  {
    group: 'Global Shell',
    items: [
      { keys: ['?'], description: 'Toggle this Keyboard Shortcuts reference' },
    ],
  },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const {
    personaProfile,
    activeQueueCount,
    openDriftCount,
    resettingDemo,
    resetDemoData,
    tourDismissed,
    setTourDismissed,
    shortcutsOpen,
    setShortcutsOpen,
  } = useWorkspace();

  const [mobileNavOpen, setMobileNavOpen] = React.useState(false);
  const [overflowOpen, setOverflowOpen] = React.useState(false);
  const overflowRef = React.useRef<HTMLDivElement>(null);

  // Close mobile nav on route change
  React.useEffect(() => {
    setMobileNavOpen(false);
  }, [pathname]);

  // Close overflow menu on outside click or Escape
  React.useEffect(() => {
    if (!overflowOpen) return;

    const handleMouseDown = (event: MouseEvent) => {
      if (
        overflowRef.current &&
        !overflowRef.current.contains(event.target as Node)
      ) {
        setOverflowOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOverflowOpen(false);
      }
    };

    document.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [overflowOpen]);

  const breadcrumbs = getBreadcrumbs(pathname);

  const renderRailContent = (isMobile = false) => (
    <div className="flex flex-col h-full bg-[#F8FAFC]">
      {/* Brand Wordmark Header (52px to align seamlessly with Top Utility Bar) */}
      <div className="h-[52px] px-3.5 border-b border-[#E2E8F0] flex items-center justify-between gap-2 shrink-0">
        <Link
          href="/queue"
          className="flex items-center gap-2.5 min-w-0 group"
        >
          <span className="h-7 w-7 rounded-md bg-[#0F172A] text-white inline-flex items-center justify-center shrink-0 shadow-[0_1px_2px_rgba(15,23,42,0.18)]">
            <ShieldCheck className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="text-[13px] font-semibold tracking-tight text-[#0F172A] leading-tight truncate">
              ClearPath Financial
            </div>
            <div className="font-mono text-[10px] text-[#64748B] leading-tight tabular-nums truncate">
              {CLEARPATH_ENTITY.nmlsLabel} · Review OS
            </div>
          </div>
        </Link>
        {isMobile && (
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close navigation menu"
            className="h-7 w-7 rounded-md inline-flex items-center justify-center text-[#64748B] hover:text-[#0F172A] hover:bg-[#E2E8F0]/60 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* 5 Primary Views */}
      <nav aria-label="Primary navigation" className="flex-1 px-2.5 py-3 space-y-0.5 overflow-y-auto">
        <div className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
          Workspace
        </div>
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = item.matchPrefix.some((prefix) =>
            pathname?.startsWith(prefix),
          );

          const badgeCount =
            item.badgeKey === 'queue'
              ? activeQueueCount
              : item.badgeKey === 'drift'
                ? openDriftCount
                : null;

          const isDriftAlert =
            item.badgeKey === 'drift' &&
            typeof badgeCount === 'number' &&
            badgeCount > 0;

          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? 'page' : undefined}
              className={cn(
                'flex items-center justify-between gap-2 h-8 px-2.5 rounded-md text-[13px] transition-colors',
                isActive
                  ? 'bg-white text-[#0F172A] font-medium border border-[#E2E8F0] shadow-[0_1px_1px_rgba(15,23,42,0.03)]'
                  : 'text-[#475569] hover:text-[#0F172A] hover:bg-[#E2E8F0]/50 border border-transparent',
              )}
            >
              <span className="flex items-center gap-2 min-w-0">
                <Icon
                  className={cn(
                    'h-4 w-4 shrink-0',
                    isActive ? 'text-[#0F172A]' : 'text-[#64748B]',
                  )}
                  aria-hidden="true"
                />
                <span className="truncate">{item.label}</span>
              </span>

              {typeof badgeCount === 'number' && (
                <span
                  className={cn(
                    'inline-flex items-center justify-center min-w-[20px] h-[18px] px-1.5 rounded-full font-mono text-[10.5px] font-semibold tabular-nums border',
                    isDriftAlert
                      ? 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]'
                      : isActive
                        ? 'bg-[#0F172A] text-white border-[#0F172A]'
                        : 'bg-[#F1F5F9] text-[#475569] border-[#E2E8F0]',
                  )}
                >
                  {badgeCount}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      {/* Active Persona & 25-Mo Retention Footer */}
      <div className="p-2.5 border-t border-[#E2E8F0] space-y-2 shrink-0">
        <div className="rounded-md bg-white border border-[#E2E8F0] px-2.5 py-2">
          <div className="flex items-center gap-1.5">
            <span
              className={cn(
                'h-2 w-2 rounded-full shrink-0',
                personaProfile.dotColorClass,
              )}
              aria-hidden="true"
            />
            <span className="text-xs font-medium text-[#0F172A] truncate">
              {personaProfile.actorName}
            </span>
          </div>
          <p className="text-[11px] text-[#64748B] truncate mt-0.5 pl-3.5">
            {personaProfile.title}
          </p>
        </div>

        <div className="px-1.5 py-1">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#334155]">
            <Archive className="h-3.5 w-3.5 text-[#64748B] shrink-0" />
            <span>25-Mo Reg N/Z/B Archive</span>
          </div>
          <p className="mt-0.5 pl-5 font-mono text-[9.5px] text-[#64748B] tabular-nums leading-snug">
            12 CFR §§ 1014.5 · 1026.25 · 1002.12
          </p>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen w-full max-w-full min-w-0 flex overflow-x-clip bg-white text-[#0F172A]">
      {/* Desktop Slim 220px Left Rail */}
      <aside
        aria-label="Workspace sidebar"
        className="hidden lg:flex lg:flex-col w-[220px] shrink-0 border-r border-[#E2E8F0] sticky top-0 h-screen no-print"
      >
        {renderRailContent(false)}
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-[#0F172A]/40 backdrop-blur-[1px]"
            aria-hidden="true"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative z-10 w-[240px] max-w-[82vw] h-full border-r border-[#E2E8F0] shadow-xl">
            {renderRailContent(true)}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 overflow-x-clip flex flex-col min-h-screen">
        {/* Sticky 52px Top Utility Bar */}
        <header className="h-[52px] sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-[#E2E8F0] px-3.5 lg:px-5 flex items-center justify-between gap-2.5 shrink-0 no-print">
          {/* Left: Mobile Menu + Breadcrumb */}
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden h-8 w-8 rounded-md inline-flex items-center justify-center text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F5F9] cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>

            <nav
              aria-label="Breadcrumb"
              className="flex items-center gap-1.5 min-w-0 text-[13px]"
            >
              {breadcrumbs.map((segment, index) => (
                <React.Fragment key={`${segment.label}-${index}`}>
                  {index > 0 && (
                    <ChevronRight
                      className="h-3.5 w-3.5 text-[#94A3B8] shrink-0"
                      aria-hidden="true"
                    />
                  )}
                  {segment.href ? (
                    <Link
                      href={segment.href}
                      className="text-[#64748B] hover:text-[#0F172A] transition-colors truncate"
                    >
                      {segment.label}
                    </Link>
                  ) : (
                    <span
                      className={cn(
                        'font-semibold text-[#0F172A] truncate',
                        segment.mono && 'font-mono text-xs tabular-nums',
                      )}
                    >
                      {segment.label}
                    </span>
                  )}
                </React.Fragment>
              ))}
            </nav>

            <span
              className="hidden 2xl:inline-flex items-center gap-1.5 ml-2 pl-2.5 border-l border-[#E2E8F0] text-[11px] text-[#64748B] whitespace-nowrap"
            >
              <span>ClearPath Financial</span>
              <span className="text-[#CBD5E1]">·</span>
              <span className="font-mono tabular-nums">
                {CLEARPATH_ENTITY.nmlsLabel}
              </span>
            </span>
          </div>

          {/* Right: Persona Switcher + LLM OAuth Pill + New Submission + Overflow Menu */}
          <div className="flex items-center gap-2 shrink-0">
            <PersonaSwitcher />
            <LlmStatusPopover />

            <Link
              href="/submit"
              className="h-8 px-2.5 sm:px-3 rounded-md bg-[#0F172A] text-white hover:bg-[#1E293B] active:bg-[#020617] inline-flex items-center gap-1.5 text-xs font-medium transition-colors whitespace-nowrap shadow-[0_1px_1px_rgba(15,23,42,0.08)]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden md:inline">New Submission</span>
            </Link>

            {/* Overflow Menu (Reset Demo Data, Shortcuts ?, Walkthrough, Certificate) */}
            <div ref={overflowRef} className="relative">
              <Button
                variant="outline"
                size="icon"
                aria-label="Workspace actions"
                aria-expanded={overflowOpen}
                aria-haspopup="menu"
                onClick={() => setOverflowOpen((prev) => !prev)}
              >
                <MoreHorizontal className="h-4 w-4 text-[#475569]" />
              </Button>

              {overflowOpen && (
                <div
                  role="menu"
                  className="absolute right-0 top-[calc(100%+6px)] z-50 w-56 bg-white border border-[#E2E8F0] rounded-lg shadow-[0_14px_32px_rgba(15,23,42,0.14)] py-1"
                >
                  <button
                    type="button"
                    role="menuitem"
                    disabled={resettingDemo}
                    onClick={async () => {
                      setOverflowOpen(false);
                      await resetDemoData();
                    }}
                    className="w-full px-3 py-2 text-left text-xs text-[#0F172A] hover:bg-[#F8FAFC] flex items-center justify-between gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <span className="flex items-center gap-2">
                      <RotateCcw
                        className={cn(
                          'h-3.5 w-3.5 text-[#64748B]',
                          resettingDemo && 'animate-spin',
                        )}
                      />
                      {resettingDemo ? 'Resetting Demo...' : 'Reset Demo Data'}
                    </span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOverflowOpen(false);
                      setShortcutsOpen(true);
                    }}
                    className="w-full px-3 py-2 text-left text-xs text-[#0F172A] hover:bg-[#F8FAFC] flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <Keyboard className="h-3.5 w-3.5 text-[#64748B]" />
                      Keyboard Shortcuts
                    </span>
                    <kbd className="px-1.5 py-0.5 rounded bg-[#F1F5F9] border border-[#E2E8F0] font-mono text-[10px] text-[#475569]">
                      ?
                    </kbd>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOverflowOpen(false);
                      setTourDismissed(!tourDismissed);
                    }}
                    className="w-full px-3 py-2 text-left text-xs text-[#0F172A] hover:bg-[#F8FAFC] flex items-center gap-2 cursor-pointer"
                  >
                    <Compass className="h-3.5 w-3.5 text-[#64748B]" />
                    {tourDismissed
                      ? 'Show Demo Walkthrough'
                      : 'Hide Demo Walkthrough'}
                  </button>

                  <div className="my-1 border-t border-[#E2E8F0]" />

                  <Link
                    href="/audit/certificate"
                    role="menuitem"
                    onClick={() => setOverflowOpen(false)}
                    className="w-full px-3 py-2 text-left text-xs text-[#0F172A] hover:bg-[#F8FAFC] flex items-center gap-2"
                  >
                    <FileCheck2 className="h-3.5 w-3.5 text-[#64748B]" />
                    Examiner Audit Certificate
                  </Link>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Active View Viewport */}
        <main className="flex-1 min-w-0 overflow-x-clip bg-white">{children}</main>
      </div>

      {/* Subtle Dismissible Evaluator Walkthrough Pill */}
      <EvaluatorTourPill />

      {/* Keyboard Shortcuts Reference Modal */}
      <Dialog open={shortcutsOpen} onOpenChange={setShortcutsOpen}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>Keyboard Shortcuts</DialogTitle>
            <DialogDescription>
              High-throughput triage shortcuts for ClearPath Review.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            {KEYBOARD_SHORTCUT_GROUPS.map((section) => (
              <div key={section.group} className="space-y-2">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                  {section.group}
                </h3>
                <div className="divide-y divide-[#F1F5F9] border border-[#E2E8F0] rounded-md overflow-hidden">
                  {section.items.map((item) => (
                    <div
                      key={item.description}
                      className="px-3 py-2 flex items-center justify-between gap-3 bg-white"
                    >
                      <span className="text-xs text-[#334155]">
                        {item.description}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        {item.keys.map((key) => (
                          <kbd
                            key={key}
                            className="inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded bg-[#F8FAFC] border border-[#CBD5E1] font-mono text-[11px] font-medium text-[#0F172A] shadow-[0_1px_0_#CBD5E1]"
                          >
                            {key}
                          </kbd>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </DialogBody>
        </DialogContent>
      </Dialog>
    </div>
  );
}
