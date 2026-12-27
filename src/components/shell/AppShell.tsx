'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  BarChart3,
  BookOpenCheck,
  Clock,
  FileCheck2,
  FolderKanban,
  Gavel,
  Globe,
  Inbox,
  Kanban,
  Menu,
  Percent,
  Plus,
  Scale,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { AccountSwitcher } from './AccountSwitcher';
import { AiSettingsDialog } from './AiSettingsDialog';
import { CommandPalette } from './CommandPalette';
import { HelpGuideDialog } from './HelpGuideDialog';
import {
  PERSONA_PROFILES,
  type WorkspacePersona,
  type WorkspaceRoleCounts,
  useWorkspace,
} from './WorkspaceProvider';

interface RoleNavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  isActive: (pathname: string, tabParam: string | null) => boolean;
  getCount?: (counts: WorkspaceRoleCounts) => number | null;
  hideZero?: boolean;
}

const ROLE_NAV_ITEMS: Record<WorkspacePersona, readonly RoleNavItem[]> = {
  COMPLIANCE_REVIEWER: [
    {
      label: 'Inbox',
      href: '/queue',
      icon: Inbox,
      isActive: (p) => p === '/' || p.startsWith('/queue') || p.startsWith('/assets'),
      getCount: (c) => c.complianceInbox,
    },
    {
      label: 'Board',
      href: '/board',
      icon: Kanban,
      isActive: (p) => p.startsWith('/board'),
    },
    {
      label: 'Rates',
      href: '/rates',
      icon: Percent,
      isActive: (p) => p.startsWith('/rates'),
    },
    {
      label: 'Policy',
      href: '/policy',
      icon: Gavel,
      isActive: (p) => p.startsWith('/policy'),
    },
    {
      label: 'Reports',
      href: '/analytics',
      icon: BarChart3,
      isActive: (p) => p.startsWith('/analytics'),
    },
  ],
  LEGAL_APPROVER: [
    {
      label: 'Escalations',
      href: '/escalations',
      icon: Scale,
      isActive: (p) => p.startsWith('/escalations') || p.startsWith('/assets'),
      getCount: (c) => c.legalEscalations,
    },
    {
      label: 'Board',
      href: '/board',
      icon: Kanban,
      isActive: (p) => p.startsWith('/board'),
    },
    {
      label: 'Policy & Rates',
      href: '/policy',
      icon: Gavel,
      isActive: (p) => p.startsWith('/policy') || p.startsWith('/rates'),
    },
    {
      label: 'Audit Trail',
      href: '/analytics?tab=audit',
      icon: FileCheck2,
      isActive: (p) => p.startsWith('/analytics'),
    },
  ],
  MARKETER: [
    {
      label: 'My Campaigns',
      href: '/campaigns',
      icon: FolderKanban,
      isActive: (p) => p.startsWith('/campaigns') || p.startsWith('/assets'),
      getCount: (c) => c.marketerRevisions,
      hideZero: true,
    },
    {
      label: 'Approved Copy',
      href: '/library',
      icon: BookOpenCheck,
      isActive: (p) => p.startsWith('/library'),
    },
  ],
  AFFILIATE_OPS: [
    {
      label: 'Partners',
      href: '/affiliates',
      icon: Globe,
      isActive: (p, tab) =>
        (p.startsWith('/affiliates') && tab !== 'expiring') ||
        p.startsWith('/assets'),
      getCount: (c) => c.affiliateDrifted,
      hideZero: true,
    },
    {
      label: 'Expirations',
      href: '/affiliates?tab=expiring',
      icon: Clock,
      isActive: (p, tab) => p.startsWith('/affiliates') && tab === 'expiring',
      getCount: (c) => c.affiliateExpiring,
      hideZero: true,
    },
    {
      label: 'Live Rates',
      href: '/rates',
      icon: Percent,
      isActive: (p) => p.startsWith('/rates'),
    },
  ],
};

function resolveRouteTitle(
  pathname: string,
  tabParam: string | null,
  persona: WorkspacePersona,
): string {
  if (pathname === '/' || pathname.startsWith('/queue')) return 'Inbox';
  if (pathname.startsWith('/board')) return 'Board';
  if (pathname.startsWith('/escalations')) return 'Escalations';
  if (pathname.startsWith('/campaigns')) return 'My Campaigns';
  if (pathname.startsWith('/library')) return 'Approved Copy';
  if (pathname.startsWith('/submit')) return 'New Campaign';
  if (pathname.startsWith('/rates')) {
    return persona === 'AFFILIATE_OPS' ? 'Live Rates' : 'Rates';
  }
  if (pathname.startsWith('/policy')) {
    return persona === 'LEGAL_APPROVER' ? 'Policy & Rates' : 'Policy';
  }
  if (pathname.startsWith('/analytics')) {
    return persona === 'LEGAL_APPROVER' || tabParam === 'audit'
      ? 'Audit Trail'
      : 'Reports';
  }
  if (pathname.startsWith('/affiliates')) {
    return tabParam === 'expiring' ? 'Expirations' : 'Partners';
  }
  if (pathname.startsWith('/assets/')) {
    const rawId = decodeURIComponent(
      pathname.replace('/assets/', '').split('/')[0] || '',
    );
    return rawId || 'Asset review';
  }
  return 'ClearPath Review';
}

function SearchParamsSync({
  onTabChange,
}: {
  onTabChange: (tab: string | null) => void;
}) {
  const searchParams = useSearchParams();
  const tab = searchParams.get('tab');

  React.useEffect(() => {
    onTabChange(tab);
  }, [tab, onTabChange]);

  return null;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? '/queue';
  const {
    persona,
    counts,
    llmStatus,
    setCommandPaletteOpen,
    setAiSettingsOpen,
    headerActions,
    setHeaderActionsSlot,
    headerTitle,
  } = useWorkspace();

  const [mobileNavOpen, setMobileNavOpen] = React.useState(false);
  const [tabParam, setTabParam] = React.useState<string | null>(null);

  React.useEffect(() => {
    setMobileNavOpen(false);
  }, [pathname, tabParam]);

  const navItems = ROLE_NAV_ITEMS[persona];
  const homeRoute = PERSONA_PROFILES[persona].homeRoute;
  const isAssetDetail = pathname.startsWith('/assets/');
  const routeTitle =
    headerTitle ?? resolveRouteTitle(pathname, tabParam, persona);

  const isAiConnected =
    llmStatus.provider === 'OPENROUTER_OAUTH' ||
    llmStatus.provider === 'OPENROUTER_SESSION_KEY';

  const renderSidebar = (isMobile = false) => (
    <div className="flex flex-col h-full bg-canvas">
      {/* Brand Wordmark Header (48px aligned with top bar) */}
      <div className="h-12 px-4 border-b border-line flex items-center justify-between gap-2 shrink-0">
        <Link
          href={homeRoute}
          className="flex items-center gap-2 min-w-0 group"
        >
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

      {/* Role-Scoped Navigation */}
      <nav
        aria-label="Primary navigation"
        className="flex-1 px-2.5 py-2.5 space-y-0.5 overflow-y-auto"
      >
        {persona === 'MARKETER' && (
          <div className="pb-2">
            <Link
              href="/submit"
              className={cn(
                'w-full h-8 px-2.5 rounded-md inline-flex items-center justify-center gap-1.5 text-[13px] font-medium transition-colors duration-100',
                'bg-primary text-surface hover:bg-primary-hover',
              )}
            >
              <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>New Campaign</span>
            </Link>
          </div>
        )}

        {navItems.map((item) => {
          const Icon = item.icon;
          const active = item.isActive(pathname, tabParam);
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

      {/* Bottom Utility Row + Account Switcher */}
      <div className="shrink-0">
        <div className="px-2.5 pb-2">
          <button
            type="button"
            onClick={() => setAiSettingsOpen(true)}
            className="w-full flex items-center justify-between gap-2 h-8 px-2.5 rounded-md text-[12.5px] font-medium text-ink-secondary hover:bg-surface-hover hover:text-ink transition-colors duration-100 cursor-pointer"
          >
            <span className="flex items-center gap-2 min-w-0">
              <SlidersHorizontal
                className="h-3.5 w-3.5 text-ink-tertiary shrink-0"
                aria-hidden="true"
              />
              <span className="truncate">AI Settings</span>
            </span>
            {isAiConnected && (
              <span
                className="h-1.5 w-1.5 rounded-full bg-success shrink-0"
                aria-label="Connected"
              />
            )}
          </button>
        </div>

        <div className="p-2 border-t border-line">
          <AccountSwitcher />
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen w-full max-w-full min-w-0 flex overflow-x-clip bg-surface text-ink">
      <React.Suspense fallback={null}>
        <SearchParamsSync onTabChange={setTabParam} />
      </React.Suspense>

      {/* Fixed 216px Left Sidebar */}
      <aside
        aria-label="Workspace sidebar"
        className="hidden lg:flex lg:flex-col w-[216px] shrink-0 border-r border-line sticky top-0 h-screen no-print"
      >
        {renderSidebar(false)}
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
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
        {/* Slim 48px Top Header Bar */}
        <header className="h-12 sticky top-0 z-30 bg-surface border-b border-line px-4 lg:px-6 flex items-center justify-between gap-4 shrink-0 no-print">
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
                href={homeRoute}
                aria-label="Back to workspace"
                className="h-7 w-7 rounded-md inline-flex items-center justify-center text-ink-tertiary hover:text-ink hover:bg-surface-hover transition-colors duration-100 shrink-0"
              >
                <ArrowLeft className="h-4 w-4" />
              </Link>
            )}

            <h1 className="text-[15px] font-semibold tracking-[-0.015em] text-ink whitespace-nowrap">
              {routeTitle}
            </h1>
          </div>

          {/* Right: Quiet Page-Specific Actions Slot + Subtle ⌘K Button */}
          <div className="flex items-center gap-2 shrink-0">
            {headerActions}
            <div
              ref={setHeaderActionsSlot}
              className="flex items-center gap-2 shrink-0 empty:hidden"
            />

            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              aria-label="Open command menu"
              className="inline-flex items-center gap-1.5 h-7 px-2 rounded-md bg-canvas border border-line text-ink-secondary hover:text-ink hover:border-line-strong text-xs transition-colors duration-100 cursor-pointer"
            >
              <Search className="h-3.5 w-3.5 text-ink-tertiary" aria-hidden="true" />
              <span className="font-mono text-[11px] text-ink-tertiary">⌘K</span>
            </button>
          </div>
        </header>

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
