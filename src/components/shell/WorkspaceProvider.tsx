'use client';

import * as React from 'react';
import { createPortal } from 'react-dom';
import { usePathname, useRouter } from 'next/navigation';
import { Toaster, toast as sonnerToast } from 'sonner';
import type {
  AffiliatePartnerDTO,
  AssetSummaryDTO,
  LlmStatusDTO,
  ReviewerDTO,
} from '@/lib/domain/types';
import { TooltipProvider } from '@/components/ui/tooltip';

export type WorkspacePersona =
  | 'COMPLIANCE_REVIEWER'
  | 'LEGAL_APPROVER'
  | 'MARKETER'
  | 'AFFILIATE_OPS';

export interface PersonaProfile {
  role: WorkspacePersona;
  shortLabel: string;
  fullLabel: string;
  actorName: string;
  title: string;
  initials: string;
  homeRoute: string;
  scopeSummary: string;
  description: string;
  dotColorClass: string;
}

export const WORKSPACE_PERSONAS: readonly WorkspacePersona[] = [
  'COMPLIANCE_REVIEWER',
  'LEGAL_APPROVER',
  'MARKETER',
  'AFFILIATE_OPS',
] as const;

export const PERSONA_PROFILES: Record<WorkspacePersona, PersonaProfile> = {
  COMPLIANCE_REVIEWER: {
    role: 'COMPLIANCE_REVIEWER',
    shortLabel: 'Compliance',
    fullLabel: 'Compliance Analyst',
    actorName: 'Maya Patel',
    title: 'Compliance Analyst',
    initials: 'MP',
    homeRoute: '/queue',
    scopeSummary: 'Daily review inbox, rates & policy',
    description:
      'Triage daily submissions, batch-approve routine ads, and maintain live rates.',
    dotColorClass: 'bg-info',
  },
  LEGAL_APPROVER: {
    role: 'LEGAL_APPROVER',
    shortLabel: 'Legal',
    fullLabel: 'Legal Counsel',
    actorName: 'Elena Vance, Esq.',
    title: 'Legal Counsel',
    initials: 'EV',
    homeRoute: '/escalations',
    scopeSummary: 'High-risk escalations & sign-off',
    description:
      'Evaluate escalated legal blockers, critical overrides, and audit readiness.',
    dotColorClass: 'bg-danger',
  },
  MARKETER: {
    role: 'MARKETER',
    shortLabel: 'Marketer',
    fullLabel: 'Growth Marketer',
    actorName: 'Alex Rivera',
    title: 'Growth Marketer',
    initials: 'AR',
    homeRoute: '/campaigns',
    scopeSummary: 'Draft campaigns & fix blockers',
    description:
      'Draft compliant campaigns, resolve revisions, and reuse approved copy.',
    dotColorClass: 'bg-success',
  },
  AFFILIATE_OPS: {
    role: 'AFFILIATE_OPS',
    shortLabel: 'Affiliate Ops',
    fullLabel: 'Affiliate Ops',
    actorName: 'Samira Chen',
    title: 'Affiliate Ops',
    initials: 'SC',
    homeRoute: '/affiliates',
    scopeSummary: 'Partner drift & expirations',
    description:
      'Monitor external publisher pages, send notices, and manage expirations.',
    dotColorClass: 'bg-warning',
  },
};

export interface WorkspaceRoleCounts {
  /** Maya Patel — Total actionable inbox items (Tier-0 + active Tier-1/Stale/Expiring) */
  complianceInbox: number | null;
  /** Maya Patel — Routine Tier-0 ads ready for fast-track approval */
  complianceTier0: number | null;
  /** Maya Patel — Non-Tier-0 primary active inbox items */
  compliancePrimary: number | null;
  /** Elena Vance, Esq. — Escalated & Tier-2 legal-gated items */
  legalEscalations: number | null;
  /** Alex Rivera — Owned marketing campaigns needing revision */
  marketerRevisions: number | null;
  /** Samira Chen — Affiliate partners with active drift */
  affiliateDrifted: number | null;
  /** Samira Chen — Expiring soon or expired approvals */
  affiliateExpiring: number | null;
}

const INITIAL_COUNTS: WorkspaceRoleCounts = {
  complianceInbox: null,
  complianceTier0: null,
  compliancePrimary: null,
  legalEscalations: null,
  marketerRevisions: null,
  affiliateDrifted: null,
  affiliateExpiring: null,
};

export function getPersonaBadgeCount(
  role: WorkspacePersona,
  counts: WorkspaceRoleCounts,
): number | null {
  switch (role) {
    case 'COMPLIANCE_REVIEWER':
      return counts.complianceInbox;
    case 'LEGAL_APPROVER':
      return counts.legalEscalations;
    case 'MARKETER':
      return counts.marketerRevisions;
    case 'AFFILIATE_OPS':
      return counts.affiliateDrifted;
  }
}

export const DEFAULT_LLM_STATUS: LlmStatusDTO = {
  mode: 'DETERMINISTIC_ONLY',
  connected: false,
  provider: 'NONE',
  activeModel: 'google/gemini-2.5-flash',
  availableModels: [
    {
      id: 'google/gemini-2.5-flash',
      label: 'Gemini 2.5 Flash',
      tier: 'FAST',
      description: 'Low-latency compliance review (default)',
    },
    {
      id: 'openrouter/free',
      label: 'OpenRouter Free Router ($0)',
      tier: 'FREE',
      description: 'Zero-cost rotating models with JSON fallback',
    },
    {
      id: 'openai/gpt-4.1-mini',
      label: 'GPT-4.1 Mini',
      tier: 'FAST',
      description: 'Balanced structured citation & rewrite reasoning',
    },
    {
      id: 'anthropic/claude-haiku-4.5',
      label: 'Claude Haiku 4.5',
      tier: 'FAST',
      description: 'Crisp UDAAP & disclosure nuance verification',
    },
    {
      id: 'anthropic/claude-sonnet-4',
      label: 'Claude Sonnet 4',
      tier: 'FRONTIER',
      description: 'Highest precision for complex mortgage & legal copy',
    },
  ],
  keyLabel: null,
  isFreeTier: false,
  creditLimitRemaining: null,
  serverDemoRemainingThisHour: null,
  degradedReason: null,
  revokeUrl: 'https://openrouter.ai/settings/keys',
};

const PERSONA_STORAGE_KEY = 'clearpath_active_persona';

export interface SetPersonaOptions {
  silent?: boolean;
  stayOnCurrentPage?: boolean;
}

export interface WorkspaceContextValue {
  // Active Persona
  persona: WorkspacePersona;
  personaProfile: PersonaProfile;
  actorName: string;
  actorRole: WorkspacePersona;
  setPersona: (persona: WorkspacePersona, options?: SetPersonaOptions) => void;

  // LLM / OAuth Status
  llmStatus: LlmStatusDTO;
  llmStatusLoading: boolean;
  refreshLlmStatus: () => Promise<void>;

  // Live Role Counts & Workspace Data
  counts: WorkspaceRoleCounts;
  activeQueueCount: number | null;
  openDriftCount: number | null;
  reviewers: ReviewerDTO[];
  workspaceAssets: AssetSummaryDTO[];
  refreshWorkspaceCounts: () => Promise<void>;
  refreshReviewers: () => Promise<void>;

  // Global Workspace Revision & Reset
  workspaceRevision: number;
  bumpWorkspaceRevision: () => void;
  resettingDemo: boolean;
  resetWorkspace: () => Promise<boolean>;
  resetDemoData: () => Promise<boolean>;

  // Global Modal / Drawer Controls
  commandPaletteOpen: boolean;
  setCommandPaletteOpen: (open: boolean) => void;
  aiSettingsOpen: boolean;
  setAiSettingsOpen: (open: boolean) => void;
  helpGuideOpen: boolean;
  setHelpGuideOpen: (open: boolean) => void;
  shortcutsOpen: boolean;
  setShortcutsOpen: (open: boolean) => void;
  teamDrawerOpen: boolean;
  setTeamDrawerOpen: (open: boolean) => void;

  // Top-Bar Header Slot & Optional Title Override
  headerActions: React.ReactNode;
  setHeaderActions: (actions: React.ReactNode) => void;
  headerActionsSlot: HTMLDivElement | null;
  setHeaderActionsSlot: (node: HTMLDivElement | null) => void;
  headerTitle: string | null;
  setHeaderTitle: (title: string | null) => void;

  // Legacy no-op compatibility helper for untouched Wave 2 files
  markStepDone: (stepId: string) => void;
}

const WorkspaceContext = React.createContext<WorkspaceContextValue | null>(
  null,
);

export function useWorkspace(): WorkspaceContextValue {
  const ctx = React.useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used inside a <WorkspaceProvider>.');
  }
  return ctx;
}

export function useOptionalWorkspace(): WorkspaceContextValue | null {
  return React.useContext(WorkspaceContext);
}

function isWorkspacePersona(value: string | null): value is WorkspacePersona {
  return (
    value === 'COMPLIANCE_REVIEWER' ||
    value === 'LEGAL_APPROVER' ||
    value === 'MARKETER' ||
    value === 'AFFILIATE_OPS'
  );
}

function isStandaloneRoute(pathname: string | null): boolean {
  if (!pathname) return false;
  return pathname.startsWith('/partner/') || pathname.startsWith('/audit/');
}

function computeRoleCounts(
  assets: AssetSummaryDTO[],
  partners: AffiliatePartnerDTO[],
  expiringAssets: AssetSummaryDTO[],
): WorkspaceRoleCounts {
  let complianceTier0 = 0;
  let compliancePrimary = 0;
  let legalEscalations = 0;
  let marketerRevisions = 0;

  for (const asset of assets) {
    if (
      asset.status === 'IN_REVIEW' &&
      asset.riskTier === 'TIER_0_FAST_TRACK'
    ) {
      complianceTier0 += 1;
    } else if (
      (asset.status === 'IN_REVIEW' &&
        asset.riskTier !== 'TIER_0_FAST_TRACK') ||
      asset.status === 'STALE_RATE_DRIFT' ||
      asset.status === 'EXPIRING_SOON' ||
      asset.status === 'EXPIRED'
    ) {
      compliancePrimary += 1;
    }

    if (
      asset.status === 'ESCALATED_LEGAL' ||
      (asset.riskTier === 'TIER_2_LEGAL' &&
        (asset.status === 'STALE_RATE_DRIFT' || asset.status === 'IN_REVIEW'))
    ) {
      legalEscalations += 1;
    }

    if (
      asset.channel !== 'AFFILIATE_PAGE' &&
      asset.status === 'CHANGES_REQUESTED'
    ) {
      marketerRevisions += 1;
    }
  }

  const affiliateDrifted = partners.filter((p) => p.activeDriftCount > 0).length;
  const affiliateExpiring = expiringAssets.length;

  return {
    complianceInbox: complianceTier0 + compliancePrimary,
    complianceTier0,
    compliancePrimary,
    legalEscalations,
    marketerRevisions,
    affiliateDrifted,
    affiliateExpiring,
  };
}

export function WorkspaceProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();

  const [persona, setPersonaState] = React.useState<WorkspacePersona>(
    'COMPLIANCE_REVIEWER',
  );
  const [llmStatus, setLlmStatus] =
    React.useState<LlmStatusDTO>(DEFAULT_LLM_STATUS);
  const [llmStatusLoading, setLlmStatusLoading] = React.useState(false);

  const [counts, setCounts] =
    React.useState<WorkspaceRoleCounts>(INITIAL_COUNTS);
  const [reviewers, setReviewers] = React.useState<ReviewerDTO[]>([]);
  const [workspaceAssets, setWorkspaceAssets] = React.useState<
    AssetSummaryDTO[]
  >([]);

  const [workspaceRevision, setWorkspaceRevision] = React.useState(0);
  const [resettingDemo, setResettingDemo] = React.useState(false);

  const [commandPaletteOpen, setCommandPaletteOpen] = React.useState(false);
  const [aiSettingsOpen, setAiSettingsOpen] = React.useState(false);
  const [helpGuideOpen, setHelpGuideOpen] = React.useState(false);
  const [teamDrawerOpen, setTeamDrawerOpen] = React.useState(false);

  const [headerActions, setHeaderActions] =
    React.useState<React.ReactNode>(null);
  const [headerActionsSlot, setHeaderActionsSlot] =
    React.useState<HTMLDivElement | null>(null);
  const [headerTitle, setHeaderTitle] = React.useState<string | null>(null);

  // Hydrate persisted persona client-side (SSR-safe)
  React.useEffect(() => {
    try {
      const savedPersona = window.sessionStorage.getItem(PERSONA_STORAGE_KEY);
      if (isWorkspacePersona(savedPersona)) {
        setPersonaState(savedPersona);
      }
    } catch {
      // Ignore storage access restrictions
    }
  }, []);

  // Reset imperative header title override across top-level route changes
  React.useEffect(() => {
    setHeaderTitle(null);
  }, [pathname]);

  const setPersona = React.useCallback(
    (next: WorkspacePersona, options?: SetPersonaOptions) => {
      setPersonaState(next);
      try {
        window.sessionStorage.setItem(PERSONA_STORAGE_KEY, next);
      } catch {
        // Ignore storage access restrictions
      }

      const profile = PERSONA_PROFILES[next];
      if (!options?.stayOnCurrentPage && !isStandaloneRoute(pathname)) {
        router.push(profile.homeRoute);
      }

      if (!options?.silent) {
        sonnerToast.info(`Switched to ${profile.actorName}`, {
          description: profile.fullLabel,
          duration: 2400,
        });
      }
    },
    [pathname, router],
  );

  const refreshLlmStatus = React.useCallback(async () => {
    setLlmStatusLoading(true);
    try {
      const res = await fetch('/api/oauth/status', {
        method: 'GET',
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = (await res.json()) as Partial<LlmStatusDTO>;
      if (data && typeof data.mode === 'string') {
        setLlmStatus((prev) => ({
          ...prev,
          ...data,
          availableModels:
            Array.isArray(data.availableModels) &&
            data.availableModels.length > 0
              ? data.availableModels
              : prev.availableModels,
          revokeUrl: data.revokeUrl || prev.revokeUrl,
        }));
      }
    } catch {
      // Retain default local rules status
    } finally {
      setLlmStatusLoading(false);
    }
  }, []);

  const refreshReviewers = React.useCallback(async () => {
    try {
      const res = await fetch('/api/reviewers', {
        method: 'GET',
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = (await res.json()) as { reviewers?: ReviewerDTO[] };
      if (Array.isArray(data.reviewers)) {
        setReviewers(data.reviewers);
      }
    } catch {
      // Ignore transient load error
    }
  }, []);

  const refreshWorkspaceCounts = React.useCallback(async () => {
    try {
      const [assetsRes, affiliatesRes] = await Promise.all([
        fetch('/api/assets', { method: 'GET', cache: 'no-store' }),
        fetch('/api/affiliates', { method: 'GET', cache: 'no-store' }),
      ]);

      let nextAssets: AssetSummaryDTO[] = [];
      let nextPartners: AffiliatePartnerDTO[] = [];
      let nextExpiring: AssetSummaryDTO[] = [];

      if (assetsRes.ok) {
        const assetsJson = (await assetsRes.json()) as {
          assets?: AssetSummaryDTO[];
        };
        if (Array.isArray(assetsJson.assets)) {
          nextAssets = assetsJson.assets;
          setWorkspaceAssets(nextAssets);
        }
      }

      if (affiliatesRes.ok) {
        const affJson = (await affiliatesRes.json()) as {
          partners?: AffiliatePartnerDTO[];
          expiringAssets?: AssetSummaryDTO[];
        };
        if (Array.isArray(affJson.partners)) {
          nextPartners = affJson.partners;
        }
        if (Array.isArray(affJson.expiringAssets)) {
          nextExpiring = affJson.expiringAssets;
        }
      }

      if (assetsRes.ok || affiliatesRes.ok) {
        setCounts(computeRoleCounts(nextAssets, nextPartners, nextExpiring));
      }
    } catch {
      // Graceful fallback
    }
  }, []);

  // Hydrate workspace counts, reviewers, and OAuth status on internal routes
  React.useEffect(() => {
    if (isStandaloneRoute(pathname)) return;
    void refreshLlmStatus();
    void refreshWorkspaceCounts();
    void refreshReviewers();
  }, [
    pathname,
    workspaceRevision,
    refreshLlmStatus,
    refreshWorkspaceCounts,
    refreshReviewers,
  ]);

  // Surface OAuth callback result query params (?oauth=connected | cancelled | error)
  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    const oauthState = url.searchParams.get('oauth');
    const oauthReason = url.searchParams.get('reason');
    if (!oauthState) return;

    if (oauthState === 'connected') {
      sonnerToast.success('OpenRouter connected', {
        description:
          'Semantic second-pass review is active for this session.',
      });
      void refreshLlmStatus();
    } else if (oauthState === 'cancelled') {
      sonnerToast.info('OpenRouter sign-in cancelled', {
        description: oauthReason || 'Built-in compliance rules remain active.',
      });
      void refreshLlmStatus();
    } else if (oauthState === 'error') {
      sonnerToast.warning('OpenRouter connection not completed', {
        description: oauthReason || 'Built-in compliance rules remain active.',
      });
      void refreshLlmStatus();
    }

    url.searchParams.delete('oauth');
    url.searchParams.delete('reason');
    window.history.replaceState({}, '', url.pathname + url.search + url.hash);
  }, [pathname, refreshLlmStatus]);

  // Global keyboard shortcuts: ⌘K / Ctrl+K (Command Palette) and ? (Shortcuts & Guide)
  React.useEffect(() => {
    if (isStandaloneRoute(pathname)) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
        return;
      }

      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        target?.isContentEditable
      ) {
        return;
      }

      if (event.key === '?') {
        event.preventDefault();
        setHelpGuideOpen((prev) => !prev);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [pathname]);

  const bumpWorkspaceRevision = React.useCallback(() => {
    setWorkspaceRevision((rev) => rev + 1);
  }, []);

  const resetWorkspace = React.useCallback(async (): Promise<boolean> => {
    setResettingDemo(true);
    try {
      const res = await fetch('/api/demo/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        sonnerToast.error('Could not reset demo workspace', {
          description: body.error || `Server returned HTTP ${res.status}`,
        });
        return false;
      }

      setWorkspaceRevision((rev) => rev + 1);
      await Promise.all([
        refreshWorkspaceCounts(),
        refreshReviewers(),
        refreshLlmStatus(),
      ]);
      router.refresh();

      sonnerToast.success('Demo workspace reset', {
        description: 'Restored all campaigns, live rates, partners, and audit history.',
      });
      return true;
    } catch (err) {
      sonnerToast.error('Could not reset demo workspace', {
        description:
          err instanceof Error ? err.message : 'Unable to reach reset endpoint.',
      });
      return false;
    } finally {
      setResettingDemo(false);
    }
  }, [refreshWorkspaceCounts, refreshReviewers, refreshLlmStatus, router]);

  const markStepDone = React.useCallback((_stepId: string) => {
    // Legacy compatibility no-op
  }, []);

  const personaProfile = PERSONA_PROFILES[persona];

  const value = React.useMemo<WorkspaceContextValue>(
    () => ({
      persona,
      personaProfile,
      actorName: personaProfile.actorName,
      actorRole: persona,
      setPersona,
      llmStatus,
      llmStatusLoading,
      refreshLlmStatus,
      counts,
      activeQueueCount: counts.complianceInbox,
      openDriftCount: counts.affiliateDrifted,
      reviewers,
      workspaceAssets,
      refreshWorkspaceCounts,
      refreshReviewers,
      workspaceRevision,
      bumpWorkspaceRevision,
      resettingDemo,
      resetWorkspace,
      resetDemoData: resetWorkspace,
      commandPaletteOpen,
      setCommandPaletteOpen,
      aiSettingsOpen,
      setAiSettingsOpen,
      helpGuideOpen,
      setHelpGuideOpen,
      shortcutsOpen: helpGuideOpen,
      setShortcutsOpen: setHelpGuideOpen,
      teamDrawerOpen,
      setTeamDrawerOpen,
      headerActions,
      setHeaderActions,
      headerActionsSlot,
      setHeaderActionsSlot,
      headerTitle,
      setHeaderTitle,
      markStepDone,
    }),
    [
      persona,
      personaProfile,
      setPersona,
      llmStatus,
      llmStatusLoading,
      refreshLlmStatus,
      counts,
      reviewers,
      workspaceAssets,
      refreshWorkspaceCounts,
      refreshReviewers,
      workspaceRevision,
      bumpWorkspaceRevision,
      resettingDemo,
      resetWorkspace,
      commandPaletteOpen,
      aiSettingsOpen,
      helpGuideOpen,
      teamDrawerOpen,
      headerActions,
      headerActionsSlot,
      headerTitle,
      markStepDone,
    ],
  );

  return (
    <WorkspaceContext.Provider value={value}>
      <TooltipProvider delayDuration={150}>
        {children}
        <Toaster
          position="bottom-right"
          offset={16}
          richColors={false}
          closeButton
        />
      </TooltipProvider>
    </WorkspaceContext.Provider>
  );
}

/**
 * Declaratively portal 1–2 quiet page-specific actions into the 48px AppShell top bar.
 */
export function PageHeaderActions({
  children,
}: {
  children: React.ReactNode;
}) {
  const ctx = useOptionalWorkspace();
  if (!ctx?.headerActionsSlot) return null;
  return createPortal(children, ctx.headerActionsSlot);
}

/**
 * Optionally override the 48px AppShell top bar title for dynamic routes (e.g. /assets/[id]).
 */
export function PageHeaderTitle({ title }: { title: string | null }) {
  const ctx = useOptionalWorkspace();
  const setHeaderTitle = ctx?.setHeaderTitle;

  React.useEffect(() => {
    if (!setHeaderTitle) return;
    setHeaderTitle(title);
    return () => setHeaderTitle(null);
  }, [setHeaderTitle, title]);

  return null;
}
