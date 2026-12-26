'use client';

import * as React from 'react';
import { usePathname, useRouter } from 'next/navigation';
import type { AnalyticsDTO, LlmStatusDTO } from '@/lib/domain/types';
import { useToast } from '@/components/ui/toast';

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
    fullLabel: 'Compliance Reviewer',
    actorName: 'Maya Patel',
    title: 'Senior Compliance Analyst',
    description: 'Triage all tiers, batch-approve Tier 0, and escalate legal blockers.',
    dotColorClass: 'bg-[#2563EB]',
  },
  LEGAL_APPROVER: {
    role: 'LEGAL_APPROVER',
    shortLabel: 'Legal',
    fullLabel: 'Legal Approver',
    actorName: 'Elena Vance, Esq.',
    title: 'Associate General Counsel',
    description: 'Tier-2 Legal escalations, final sign-off, and Critical override authority.',
    dotColorClass: 'bg-[#DC2626]',
  },
  MARKETER: {
    role: 'MARKETER',
    shortLabel: 'Marketer',
    fullLabel: 'Growth Marketer',
    actorName: 'Alex Rivera',
    title: 'Growth Marketing Lead',
    description: 'Shift-left Pre-Flight drafting, CSV/email intake, and v(n+1) revisions.',
    dotColorClass: 'bg-[#059669]',
  },
  AFFILIATE_OPS: {
    role: 'AFFILIATE_OPS',
    shortLabel: 'Affiliate Ops',
    fullLabel: 'Affiliate Operations',
    actorName: 'Samira Chen',
    title: 'Partner Compliance Ops',
    description: 'Live partner URL scans, drift remediation notices, and portal links.',
    dotColorClass: 'bg-[#D97706]',
  },
};

export interface EvaluatorTourStep {
  id: string;
  order: number;
  title: string;
  href: string;
  description: string;
}

export const EVALUATOR_TOUR_STEPS: readonly EvaluatorTourStep[] = [
  {
    id: 'batch-approve-tier0',
    order: 1,
    title: 'Batch-Approve Tier 0 & Reg Z Precision',
    href: '/queue',
    description: 'Fast-track APR-only Search Ad beside flagged $0-fee Card ad',
  },
  {
    id: 'delta-diff-precedents',
    order: 2,
    title: 'Review v1→v2 Delta Diff & Precedents',
    href: '/assets/CP-2026-003',
    description: 'See collapsed "Verified in v1" blocks & 1-click UDAAP rewrite',
  },
  {
    id: 'rate-card-cascade',
    order: 3,
    title: 'Trigger Live Rate-Card Blast Radius',
    href: '/policy',
    description: 'Raise Personal Loan APR (7.49% → 7.99%) to cascade stale drift',
  },
  {
    id: 'affiliate-cloak-scan',
    order: 4,
    title: 'Scan Cloaked Affiliate & Partner Link',
    href: '/affiliates',
    description: 'Re-scan FastLoansReview.io for hidden markup & partner portal',
  },
  {
    id: 'import-export-audit',
    order: 5,
    title: 'Import Excel/Email & Export Reg N Audit',
    href: '/submit',
    description: 'Import 5-row CSV or forwarded email, then export SHA-256 packet',
  },
] as const;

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
const TOUR_STEPS_STORAGE_KEY = 'clearpath_tour_completed_v1';
const TOUR_DISMISSED_STORAGE_KEY = 'clearpath_tour_dismissed_v1';

export interface WorkspaceContextValue {
  // Active Persona
  persona: WorkspacePersona;
  personaProfile: PersonaProfile;
  actorName: string;
  actorRole: WorkspacePersona;
  setPersona: (persona: WorkspacePersona, options?: { silent?: boolean }) => void;

  // LLM / OAuth Status
  llmStatus: LlmStatusDTO;
  llmStatusLoading: boolean;
  refreshLlmStatus: () => Promise<void>;

  // Live Sidebar Counts
  activeQueueCount: number | null;
  openDriftCount: number | null;
  refreshWorkspaceCounts: () => Promise<void>;

  // Global Workspace Revision & Demo Reset
  workspaceRevision: number;
  bumpWorkspaceRevision: () => void;
  resettingDemo: boolean;
  resetDemoData: () => Promise<boolean>;

  // Evaluator Walkthrough Milestones
  completedSteps: Set<string>;
  markStepDone: (stepId: string) => void;
  toggleStepDone: (stepId: string) => void;
  resetTourSteps: () => void;
  tourDismissed: boolean;
  setTourDismissed: (dismissed: boolean) => void;

  // Keyboard Shortcuts Modal
  shortcutsOpen: boolean;
  setShortcutsOpen: (open: boolean) => void;
}

const WorkspaceContext = React.createContext<WorkspaceContextValue | null>(null);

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

export function WorkspaceProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { toast } = useToast();

  const [persona, setPersonaState] = React.useState<WorkspacePersona>(
    'COMPLIANCE_REVIEWER',
  );
  const [llmStatus, setLlmStatus] =
    React.useState<LlmStatusDTO>(DEFAULT_LLM_STATUS);
  const [llmStatusLoading, setLlmStatusLoading] = React.useState(false);

  const [activeQueueCount, setActiveQueueCount] = React.useState<number | null>(
    null,
  );
  const [openDriftCount, setOpenDriftCount] = React.useState<number | null>(
    null,
  );

  const [workspaceRevision, setWorkspaceRevision] = React.useState(0);
  const [resettingDemo, setResettingDemo] = React.useState(false);

  const [completedSteps, setCompletedSteps] = React.useState<Set<string>>(
    () => new Set(),
  );
  const [tourDismissed, setTourDismissedState] = React.useState(false);
  const [shortcutsOpen, setShortcutsOpen] = React.useState(false);

  // Hydrate persisted persona + tour state client-side (SSR-safe)
  React.useEffect(() => {
    try {
      const savedPersona = window.sessionStorage.getItem(PERSONA_STORAGE_KEY);
      if (isWorkspacePersona(savedPersona)) {
        setPersonaState(savedPersona);
      }
    } catch {
      // Ignore storage access restrictions
    }

    try {
      const savedSteps = window.localStorage.getItem(TOUR_STEPS_STORAGE_KEY);
      if (savedSteps) {
        const parsed = JSON.parse(savedSteps) as unknown;
        if (Array.isArray(parsed)) {
          setCompletedSteps(
            new Set(parsed.filter((item): item is string => typeof item === 'string')),
          );
        }
      }
      const savedDismissed = window.localStorage.getItem(
        TOUR_DISMISSED_STORAGE_KEY,
      );
      if (savedDismissed === 'true') {
        setTourDismissedState(true);
      }
    } catch {
      // Ignore storage access restrictions
    }
  }, []);

  const setPersona = React.useCallback(
    (next: WorkspacePersona, options?: { silent?: boolean }) => {
      setPersonaState(next);
      try {
        window.sessionStorage.setItem(PERSONA_STORAGE_KEY, next);
      } catch {
        // Ignore storage restrictions
      }
      if (!options?.silent) {
        const profile = PERSONA_PROFILES[next];
        toast({
          title: `Switched persona to ${profile.shortLabel}`,
          description: `Acting as ${profile.actorName} (${profile.title})`,
          variant: 'info',
          durationMs: 2600,
        });
      }
    },
    [toast],
  );

  const refreshLlmStatus = React.useCallback(async () => {
    setLlmStatusLoading(true);
    try {
      const res = await fetch('/api/oauth/status', {
        method: 'GET',
        cache: 'no-store',
      });
      if (!res.ok) {
        // API may not be mounted yet during phased build — gracefully retain default
        return;
      }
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
      // Graceful fallback — Deterministic <50ms mode remains active
    } finally {
      setLlmStatusLoading(false);
    }
  }, []);

  const refreshWorkspaceCounts = React.useCallback(async () => {
    try {
      const res = await fetch('/api/analytics', {
        method: 'GET',
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = (await res.json()) as Partial<AnalyticsDTO>;
      if (data?.kpis) {
        if (typeof data.kpis.activeQueueCount === 'number') {
          setActiveQueueCount(data.kpis.activeQueueCount);
        }
        if (typeof data.kpis.openDriftAlertsCount === 'number') {
          setOpenDriftCount(data.kpis.openDriftAlertsCount);
        }
      }
    } catch {
      // Graceful fallback when API is not yet available
    }
  }, []);

  // Load live OAuth status & sidebar counts on internal workspace routes
  React.useEffect(() => {
    if (isStandaloneRoute(pathname)) return;
    void refreshLlmStatus();
    void refreshWorkspaceCounts();
  }, [pathname, workspaceRevision, refreshLlmStatus, refreshWorkspaceCounts]);

  // Surface OAuth callback result query params (?oauth=connected | cancelled | error)
  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    const oauthState = url.searchParams.get('oauth');
    const oauthReason = url.searchParams.get('reason');
    if (!oauthState) return;

    if (oauthState === 'connected') {
      toast({
        title: 'OpenRouter OAuth connected',
        description:
          'Hybrid AI semantic review is active in your encrypted session cookie.',
        variant: 'success',
      });
      void refreshLlmStatus();
    } else if (oauthState === 'cancelled') {
      toast({
        title: 'OpenRouter OAuth cancelled',
        description:
          oauthReason ||
          'Deterministic compliance checks remain 100% active (<50ms).',
        variant: 'info',
      });
      void refreshLlmStatus();
    } else if (oauthState === 'error') {
      toast({
        title: 'OpenRouter OAuth not completed',
        description:
          oauthReason ||
          'Deterministic compliance checks remain 100% active (<50ms).',
        variant: 'warning',
      });
      void refreshLlmStatus();
    }

    url.searchParams.delete('oauth');
    url.searchParams.delete('reason');
    window.history.replaceState({}, '', url.pathname + url.search + url.hash);
  }, [pathname, toast, refreshLlmStatus]);

  // Global '?' shortcut to toggle Keyboard Shortcuts modal inside workspace
  React.useEffect(() => {
    if (isStandaloneRoute(pathname)) return;

    const handleKeyDown = (event: KeyboardEvent) => {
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
        setShortcutsOpen((prev) => !prev);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [pathname]);

  const persistTourSteps = React.useCallback((next: Set<string>) => {
    try {
      window.localStorage.setItem(
        TOUR_STEPS_STORAGE_KEY,
        JSON.stringify(Array.from(next)),
      );
    } catch {
      // Ignore storage restrictions
    }
  }, []);

  const markStepDone = React.useCallback(
    (stepId: string) => {
      setCompletedSteps((prev) => {
        if (prev.has(stepId)) return prev;
        const next = new Set(prev);
        next.add(stepId);
        persistTourSteps(next);
        return next;
      });
    },
    [persistTourSteps],
  );

  const toggleStepDone = React.useCallback(
    (stepId: string) => {
      setCompletedSteps((prev) => {
        const next = new Set(prev);
        if (next.has(stepId)) {
          next.delete(stepId);
        } else {
          next.add(stepId);
        }
        persistTourSteps(next);
        return next;
      });
    },
    [persistTourSteps],
  );

  const resetTourSteps = React.useCallback(() => {
    const empty = new Set<string>();
    setCompletedSteps(empty);
    persistTourSteps(empty);
  }, [persistTourSteps]);

  const setTourDismissed = React.useCallback((dismissed: boolean) => {
    setTourDismissedState(dismissed);
    try {
      window.localStorage.setItem(
        TOUR_DISMISSED_STORAGE_KEY,
        dismissed ? 'true' : 'false',
      );
    } catch {
      // Ignore storage restrictions
    }
  }, []);

  const bumpWorkspaceRevision = React.useCallback(() => {
    setWorkspaceRevision((rev) => rev + 1);
  }, []);

  const resetDemoData = React.useCallback(async (): Promise<boolean> => {
    setResettingDemo(true);
    try {
      const res = await fetch('/api/demo/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        toast({
          title: 'Failed to reset demo data',
          description: body.error || `Server returned HTTP ${res.status}`,
          variant: 'error',
        });
        return false;
      }

      resetTourSteps();
      setWorkspaceRevision((rev) => rev + 1);
      await Promise.all([refreshWorkspaceCounts(), refreshLlmStatus()]);
      router.refresh();

      toast({
        title: 'Demo workspace reset',
        description:
          'Restored all 14 assets, live rate cards, affiliates, and SHA-256 audit chain.',
        variant: 'success',
      });
      return true;
    } catch (err) {
      toast({
        title: 'Failed to reset demo data',
        description:
          err instanceof Error ? err.message : 'Unable to reach reset endpoint.',
        variant: 'error',
      });
      return false;
    } finally {
      setResettingDemo(false);
    }
  }, [resetTourSteps, refreshWorkspaceCounts, refreshLlmStatus, router, toast]);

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
      activeQueueCount,
      openDriftCount,
      refreshWorkspaceCounts,
      workspaceRevision,
      bumpWorkspaceRevision,
      resettingDemo,
      resetDemoData,
      completedSteps,
      markStepDone,
      toggleStepDone,
      resetTourSteps,
      tourDismissed,
      setTourDismissed,
      shortcutsOpen,
      setShortcutsOpen,
    }),
    [
      persona,
      personaProfile,
      setPersona,
      llmStatus,
      llmStatusLoading,
      refreshLlmStatus,
      activeQueueCount,
      openDriftCount,
      refreshWorkspaceCounts,
      workspaceRevision,
      bumpWorkspaceRevision,
      resettingDemo,
      resetDemoData,
      completedSteps,
      markStepDone,
      toggleStepDone,
      resetTourSteps,
      tourDismissed,
      setTourDismissed,
      shortcutsOpen,
    ],
  );

  return (
    <WorkspaceContext.Provider value={value}>
      {children}
    </WorkspaceContext.Provider>
  );
}
