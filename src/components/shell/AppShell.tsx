'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  ArrowLeft,
  BarChart3,
  Compass,
  Gavel,
  Globe,
  HelpCircle,
  Inbox,
  Menu,
  Plus,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { AccountSwitcher } from './AccountSwitcher';
import { AiSettingsDialog } from './AiSettingsDialog';
import { CommandPalette } from './CommandPalette';
import { GraderTourBar } from './GraderTourBar';
import { HelpGuideDialog } from './HelpGuideDialog';
import {
  type WorkspaceRoleCounts,
  useWorkspace,
} from './WorkspaceProvider';

interface UnifiedNavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  isActive: (pathname: string) => boolean;
  getCount?: (counts: WorkspaceRoleCounts) => number | null;
  hideZero?: boolean;
}

const UNIFIED_NAV_ITEMS: readonly UnifiedNavItem[] = [
  {
    label: 'Inbox',
    href: '/queue',
    icon: Inbox,
    isActive: (p) =>
      p === '/' || p.startsWith('/queue') || p.startsWith('/assets'),
    getCount: (c) => c.totalInboxOpen,
  },
  {
    label: 'Affiliates',
    href: '/affiliates',
    icon: Globe,
    isActive: (p) => p.startsWith('/affiliates'),
    getCount: (c) => c.affiliateDrifted,
    hideZero: true,
  },
  {
    label: 'Rates & Policy',
    href: '/policy',
    icon: Gavel,
    isActive: (p) => p.startsWith('/policy') || p.startsWith('/rates'),
  },
  {
    label: 'Reports & Audit',
    href: '/analytics',
    icon: BarChart3,
    isActive: (p) => p.startsWith('/analytics'),
  },
];

function resolveRouteTitle(pathname: string): string {
  if (pathname === '/' || pathname.startsWith('/queue')) return 'Inbox';
  if (pathname.startsWith('/submit')) return 'New Campaign';
  if (pathname.startsWith('/affiliates')) return 'Affiliates';
  if (pathname.startsWith('/policy') || pathname.startsWith('/rates')) {
    return 'Rates & Policy';
  }
  if (pathname.startsWith('/analytics')) return 'Reports & Audit';
  if (pathname.startsWith('/assets/')) {
    const rawId = decodeURIComponent(
      pathname.replace('/assets/', '').split('/')[0] || '',
    );
    return rawId || 'Asset review';
  }
  return 'ClearPath Review';
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? '/queue';
  const {
    counts,
    tourOpen,
    setTourOpen,
    resettingDemo,
    resetWorkspace,
    setCommandPaletteOpen,
    setHelpGuideOpen,
    headerActions,
    setHeaderActionsSlot,
    headerTitle,
  } = useWorkspace();

  const [mobileNavOpen, setMobileNavOpen] = React.useState(false);

  React.useEffect(() => {
    setMobileNavOpen(false);
  }, [pathname]);

  const isAssetDetail = pathname.startsWith('/assets/');
  const isSubmitRoute = pathname.startsWith('/submit');
  const routeTitle = headerTitle ?? resolveRouteTitle(pathname);

  const renderSidebar = (isMobile = false) => (
    <div className="flex flex-col h-full bg-canvas">
      {/* Brand Wordmark Header (48px aligned with top bar) */}
      <div className="h-12 px-4 border-b border-line flex items-center justify-between gap-2 shrink-0">
        <Link href="/queue" className="flex items-center gap-2 min-w-0 group">
          <svg
            width="20"
            height="20"
            viewBox="0 0 20 20"
            fill="none"
            aria-hidden="true"
            className="shrink-0"
          >
            <rect width="20" height="20" rx="5" className="fill-primary" />
            <path
              d="M6 13.5L13.5 6M13.5 6H8.5M13.5 6V11"
              className="stroke-surface"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span className="text-[14px] font-semibold tracking-[-0.015em] text-ink truncate">
            ClearPath Review
          </span>
        </Link>

        {isMobile && (
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close navigation menu"
            className="h-7 w-7 rounded-md inline-flex items-center justify-center text-ink-tertiary hover:text-ink hover:bg-surface-hover transition-colors duration-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Unified 5-Item Navigation (Always Visible Across Roles) */}
      <nav
        aria-label="Primary navigation"
        className="flex-1 px-2.5 py-2.5 space-y-0.5 overflow-y-auto"
      >
        <div className="pb-2">
          <Link
            href="/submit"
            aria-current={isSubmitRoute ? 'page' : undefined}
            className={cn(
              'w-full h-8 px-2.5 rounded-md inline-flex items-center justify-center gap-1.5 text-[13px] font-medium transition-colors duration-100',
              isSubmitRoute
                ? 'bg-primary-hover text-surface ring-2 ring-focus/25'
                : 'bg-primary text-surface hover:bg-primary-hover',
            )}
          >
            <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>New Campaign</span>
          </Link>
        </div>

        {UNIFIED_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = item.isActive(pathname);
          const rawCount = item.getCount ? item.getCount(counts) : null;
          const showCount =
            typeof rawCount === 'number' &&
            (!item.hideZero || rawCount > 0);

          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex items-center justify-between gap-2 h-8 px-2.5 rounded-md text-[13px] transition-colors duration-100',
                active
                  ? 'bg-surface-active text-ink font-medium'
                  : 'text-ink-secondary hover:bg-surface-hover hover:text-ink',
              )}
            >
              <span className="flex items-center gap-2 min-w-0">
                <Icon
                  className={cn(
                    'h-4 w-4 shrink-0',
                    active ? 'text-ink' : 'text-ink-tertiary',
                  )}
                  aria-hidden="true"
                />
                <span className="truncate">{item.label}</span>
              </span>

              {showCount && (
                <span className="text-xs text-ink-tertiary tabular-nums shrink-0">
                  {rawCount}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      {/* Quiet Institutional Footer */}
      <div className="px-4 py-3 border-t border-line shrink-0">
        <div className="text-[11.5px] font-medium text-ink-secondary truncate">
          ClearPath Financial, LLC
        </div>
        <div className="text-[11px] text-ink-muted tabular-nums mt-0.5">
          NMLS #194820 · Reg N / Z / B
        </div>
      </div>
    </div>
  );

  return (
    <div
      style={
        {
          '--cp-chrome-height': tourOpen ? '88px' : '48px',
        } as React.CSSProperties
      }
      className="min-h-screen w-full max-w-full min-w-0 flex overflow-x-clip bg-surface text-ink"
    >
      {/* Fixed 216px Left Sidebar */}
      <aside
        aria-label="Workspace sidebar"
        className="hidden lg:flex lg:flex-col w-[216px] shrink-0 border-r border-line sticky top-0 h-screen"
      >
        {renderSidebar(false)}
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-ink/30 backdrop-blur-[1px]"
            aria-hidden="true"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative z-10 w-[236px] max-w-[82vw] h-full border-r border-line shadow-modal">
            {renderSidebar(true)}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 overflow-x-clip flex flex-col min-h-screen bg-surface">
        {/* Always-Visible 48px Top Header Bar */}
        <header className="h-12 sticky top-0 z-30 bg-surface border-b border-line px-4 lg:px-6 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden h-7 w-7 rounded-md inline-flex items-center justify-center text-ink-secondary hover:text-ink hover:bg-surface-hover transition-colors duration-100 cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>

            {isAssetDetail && (
              <Link
                href="/queue"
                aria-label="Back to Inbox"
                className="h-7 w-7 rounded-md inline-flex items-center justify-center text-ink-tertiary hover:text-ink hover:bg-surface-hover transition-colors duration-100 shrink-0"
              >
                <ArrowLeft className="h-4 w-4" />
              </Link>
            )}

            <h1 className="text-[15px] font-semibold tracking-[-0.015em] text-ink truncate">
              {routeTitle}
            </h1>
          </div>

          {/* Right: Page Actions + Acting-As Role Pill + Tour / Reset / Help / ⌘K */}
          <div className="flex items-center gap-1.5 shrink-0">
            {headerActions}
            <div
              ref={setHeaderActionsSlot}
              className="flex items-center gap-1.5 shrink-0 empty:hidden"
            />

            <span
              className="hidden sm:block h-4 w-px bg-line mx-1"
              aria-hidden="true"
            />

            <AccountSwitcher />

            <button
              type="button"
              onClick={() => setTourOpen(!tourOpen)}
              aria-pressed={tourOpen}
              title={tourOpen ? 'Hide 90-second tour' : 'Show 90-second tour'}
              className={cn(
                'hidden sm:inline-flex items-center gap-1 h-7 px-2 rounded-md border text-xs font-medium transition-colors duration-100 cursor-pointer whitespace-nowrap',
                tourOpen
                  ? 'bg-surface-active border-line-strong text-ink'
                  : 'bg-canvas border-line text-ink-secondary hover:text-ink hover:border-line-strong',
              )}
            >
              <Compass
                className="h-3.5 w-3.5 text-ink-tertiary shrink-0"
                aria-hidden="true"
              />
              <span>90s Tour</span>
            </button>

            <button
              type="button"
              disabled={resettingDemo}
              onClick={() => void resetWorkspace()}
              title="Reset demo workspace to clean seeded state"
              className="hidden xl:inline-flex items-center gap-1 h-7 px-2 rounded-md border border-line bg-canvas text-xs font-medium text-ink-secondary hover:text-ink hover:border-line-strong disabled:opacity-50 transition-colors duration-100 cursor-pointer whitespace-nowrap"
            >
              <RotateCcw
                className={cn(
                  'h-3.5 w-3.5 text-ink-tertiary shrink-0',
                  resettingDemo && 'animate-spin',
                )}
                aria-hidden="true"
              />
              <span>{resettingDemo ? 'Resetting…' : 'Reset Demo'}</span>
            </button>

            <button
              type="button"
              onClick={() => setHelpGuideOpen(true)}
              aria-label="Keyboard shortcuts and guide"
              title="Shortcuts & guide (?)"
              className="h-7 w-7 rounded-md border border-line bg-canvas text-ink-secondary hover:text-ink hover:border-line-strong inline-flex items-center justify-center transition-colors duration-100 cursor-pointer"
            >
              <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              aria-label="Open command menu"
              className="inline-flex items-center gap-1 h-7 px-2 rounded-md bg-canvas border border-line text-ink-secondary hover:text-ink hover:border-line-strong text-xs transition-colors duration-100 cursor-pointer"
            >
              <Search
                className="h-3.5 w-3.5 text-ink-tertiary"
                aria-hidden="true"
              />
              <span className="font-mono text-[11px] text-ink-tertiary">
                ⌘K
              </span>
            </button>
          </div>
        </header>

        {/* Non-Intrusive 90-Second Async Grader Tour Bar */}
        <GraderTourBar />

        {/* Active View Viewport */}
        <main className="flex-1 min-w-0 overflow-x-clip bg-surface">
          {children}
        </main>
      </div>

      {/* Global Shell Overlays */}
      <CommandPalette />
      <AiSettingsDialog />
      <HelpGuideDialog />
    </div>
  );
}
