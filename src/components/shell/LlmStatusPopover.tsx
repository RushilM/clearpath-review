'use client';

import * as React from 'react';
import { usePathname } from 'next/navigation';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Cpu,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { ENGINE_MODE_LABELS, type EngineMode } from '@/lib/domain/enums';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { FieldLabel, Input, Select } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/components/ui/toast';
import { useWorkspace } from './WorkspaceProvider';

type DirectKeyProvider = 'openrouter_key' | 'openai_key' | 'anthropic_key';

const DIRECT_KEY_MODELS: Record<
  DirectKeyProvider,
  Array<{ id: string; label: string }>
> = {
  openrouter_key: [
    { id: 'google/gemini-2.5-flash', label: 'google/gemini-2.5-flash' },
    { id: 'openrouter/free', label: 'openrouter/free ($0 router)' },
    { id: 'openai/gpt-4.1-mini', label: 'openai/gpt-4.1-mini' },
    { id: 'anthropic/claude-haiku-4.5', label: 'anthropic/claude-haiku-4.5' },
    { id: 'anthropic/claude-sonnet-4', label: 'anthropic/claude-sonnet-4' },
  ],
  openai_key: [
    { id: 'gpt-4.1-mini', label: 'gpt-4.1-mini (Fast)' },
    { id: 'gpt-4.1', label: 'gpt-4.1 (Frontier)' },
  ],
  anthropic_key: [
    { id: 'claude-haiku-4-5', label: 'claude-haiku-4-5 (Fast)' },
    { id: 'claude-sonnet-4-20250514', label: 'claude-sonnet-4 (Frontier)' },
  ],
};

function getModePillStyle(mode: EngineMode): {
  dot: string;
  pill: string;
  label: string;
} {
  switch (mode) {
    case 'HYBRID_OAUTH':
      return {
        dot: 'bg-[#059669]',
        pill: 'bg-[#ECFDF5] border-[#A7F3D0] text-[#047857] hover:bg-[#D1FAE5]/70',
        label: ENGINE_MODE_LABELS.HYBRID_OAUTH,
      };
    case 'HYBRID_SERVER':
      return {
        dot: 'bg-[#2563EB]',
        pill: 'bg-[#EFF6FF] border-[#BFDBFE] text-[#1D4ED8] hover:bg-[#DBEAFE]/70',
        label: ENGINE_MODE_LABELS.HYBRID_SERVER,
      };
    case 'DETERMINISTIC_FALLBACK':
      return {
        dot: 'bg-[#D97706]',
        pill: 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309] hover:bg-[#FEF3C7]/70',
        label: ENGINE_MODE_LABELS.DETERMINISTIC_FALLBACK,
      };
    case 'DETERMINISTIC_ONLY':
    default:
      return {
        dot: 'bg-[#059669]',
        pill: 'bg-white border-[#E2E8F0] text-[#334155] hover:bg-[#F8FAFC] hover:border-[#CBD5E1]',
        label: ENGINE_MODE_LABELS.DETERMINISTIC_ONLY,
      };
  }
}

export function LlmStatusPopover() {
  const pathname = usePathname();
  const { llmStatus, refreshLlmStatus } = useWorkspace();
  const { toast } = useToast();

  const [open, setOpen] = React.useState(false);
  const [activeTab, setActiveTab] = React.useState<'oauth' | 'direct'>('oauth');
  const [savingModel, setSavingModel] = React.useState(false);
  const [disconnecting, setDisconnecting] = React.useState(false);

  // Direct session key state
  const [directProvider, setDirectProvider] =
    React.useState<DirectKeyProvider>('openrouter_key');
  const [directKey, setDirectKey] = React.useState('');
  const [directModel, setDirectModel] = React.useState(
    'google/gemini-2.5-flash',
  );
  const [showKey, setShowKey] = React.useState(false);
  const [savingDirectKey, setSavingDirectKey] = React.useState(false);

  const containerRef = React.useRef<HTMLDivElement>(null);

  // Close popover on click-outside or Escape
  React.useEffect(() => {
    if (!open) return;

    const handleMouseDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const safeReturnTo =
    pathname && pathname.startsWith('/') && !pathname.startsWith('//')
      ? pathname
      : '/queue';

  const oauthStartHref = `/api/oauth/openrouter/start?returnTo=${encodeURIComponent(
    safeReturnTo,
  )}`;

  const pillStyle = getModePillStyle(llmStatus.mode);
  const isUserConnected =
    llmStatus.provider === 'OPENROUTER_OAUTH' ||
    llmStatus.provider === 'OPENROUTER_SESSION_KEY';

  const handleModelChange = async (nextModel: string) => {
    setSavingModel(true);
    try {
      const res = await fetch('/api/oauth/config', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: nextModel }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        toast({
          title: 'Could not switch model',
          description: err.error || `HTTP ${res.status}`,
          variant: 'error',
        });
        return;
      }
      await refreshLlmStatus();
      toast({
        title: 'Active LLM model updated',
        description: nextModel,
        variant: 'success',
        durationMs: 2500,
      });
    } catch {
      toast({
        title: 'Model configuration unavailable',
        description: 'OAuth config endpoint is not reachable yet.',
        variant: 'warning',
      });
    } finally {
      setSavingModel(false);
    }
  };

  const handleDisconnect = async () => {
    setDisconnecting(true);
    try {
      const res = await fetch('/api/oauth/openrouter/disconnect', {
        method: 'POST',
      });
      if (!res.ok) {
        toast({
          title: 'Failed to disconnect session',
          description: `HTTP ${res.status}`,
          variant: 'error',
        });
        return;
      }
      await refreshLlmStatus();
      toast({
        title: 'LLM session disconnected',
        description:
          'Encrypted session cookie cleared. Deterministic <50ms checks remain active.',
        variant: 'info',
      });
    } catch {
      toast({
        title: 'Disconnect failed',
        description: 'Could not reach OAuth disconnect endpoint.',
        variant: 'error',
      });
    } finally {
      setDisconnecting(false);
    }
  };

  const handleDirectProviderChange = (provider: DirectKeyProvider) => {
    setDirectProvider(provider);
    const firstModel = DIRECT_KEY_MODELS[provider]?.[0]?.id ?? '';
    setDirectModel(firstModel);
  };

  const handleSaveDirectKey = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = directKey.trim();
    if (!trimmed) {
      toast({
        title: 'API key required',
        description: 'Paste a session key or use 1-click OpenRouter OAuth.',
        variant: 'warning',
      });
      return;
    }

    setSavingDirectKey(true);
    try {
      const res = await fetch('/api/oauth/config', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: directProvider,
          apiKey: trimmed,
          model: directModel,
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        toast({
          title: 'Could not save session key',
          description: err.error || `HTTP ${res.status}`,
          variant: 'error',
        });
        return;
      }
      setDirectKey('');
      await refreshLlmStatus();
      toast({
        title: 'Session API key saved',
        description:
          'Sealed in an AES-256-GCM HttpOnly cookie (never persisted to DB).',
        variant: 'success',
      });
    } catch {
      toast({
        title: 'Save failed',
        description: 'Could not reach session key configuration endpoint.',
        variant: 'error',
      });
    } finally {
      setSavingDirectKey(false);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="dialog"
        className={cn(
          'inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border text-[11.5px] font-medium transition-colors cursor-pointer select-none whitespace-nowrap',
          pillStyle.pill,
        )}
      >
        <span
          className={cn('h-1.5 w-1.5 rounded-full shrink-0', pillStyle.dot)}
          aria-hidden="true"
        />
        <span className="max-w-[175px] truncate">{pillStyle.label}</span>
        <ChevronDown
          className={cn(
            'h-3.5 w-3.5 opacity-70 transition-transform',
            open && 'rotate-180',
          )}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Compliance AI Engine & OpenRouter OAuth"
          className="absolute right-0 top-[calc(100%+6px)] z-50 w-[388px] max-w-[calc(100vw-1.5rem)] bg-white border border-[#E2E8F0] rounded-lg shadow-[0_18px_42px_rgba(15,23,42,0.14)] overflow-hidden"
        >
          {/* Engine Status Header */}
          <div className="px-4 py-3 bg-[#F8FAFC] border-b border-[#E2E8F0]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Cpu className="h-3.5 w-3.5 text-[#0F172A]" />
                <span className="text-xs font-semibold text-[#0F172A]">
                  Compliance Analysis Engine
                </span>
              </div>
              <Badge
                tone={
                  llmStatus.mode === 'HYBRID_OAUTH'
                    ? 'emerald'
                    : llmStatus.mode === 'HYBRID_SERVER'
                      ? 'blue'
                      : llmStatus.mode === 'DETERMINISTIC_FALLBACK'
                        ? 'amber'
                        : 'neutral'
                }
                size="xs"
                dot
              >
                {pillStyle.label}
              </Badge>
            </div>
            <p className="mt-1 text-[11px] text-[#64748B] leading-relaxed">
              20 deterministic statutory &amp; security hard-stops always execute
              locally in <span className="font-mono text-[#0F172A]">&lt;50ms</span>.
              Connect an LLM for optional grounded semantic second-pass review.
            </p>

            {/* Credit / Tier / Degraded Health Badges */}
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <Badge tone="outline" size="xs" mono>
                {llmStatus.activeModel}
              </Badge>
              {llmStatus.isFreeTier && (
                <Badge tone="emerald" size="xs">
                  Free Tier ($0)
                </Badge>
              )}
              {typeof llmStatus.creditLimitRemaining === 'number' && (
                <Badge tone="slate" size="xs" mono>
                  ${llmStatus.creditLimitRemaining.toFixed(2)} credits
                </Badge>
              )}
              {llmStatus.provider === 'SERVER_DEMO' &&
                typeof llmStatus.serverDemoRemainingThisHour === 'number' && (
                  <Badge tone="blue" size="xs" mono>
                    Demo quota: {llmStatus.serverDemoRemainingThisHour}/30 hr
                  </Badge>
                )}
              {llmStatus.keyLabel && (
                <Badge tone="neutral" size="xs" mono>
                  {llmStatus.keyLabel}
                </Badge>
              )}
            </div>

            {llmStatus.degradedReason && (
              <div className="mt-2 flex items-start gap-1.5 rounded-md bg-[#FFFBEB] border border-[#FDE68A] px-2.5 py-1.5 text-[11px] text-[#92400E]">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[#D97706]" />
                <span>{llmStatus.degradedReason}</span>
              </div>
            )}
          </div>

          {/* Tabs: OAuth Connect | Direct Key */}
          <div className="p-4">
            <Tabs
              variant="pill"
              value={activeTab}
              onValueChange={(v) => setActiveTab(v as 'oauth' | 'direct')}
            >
              <TabsList className="w-full grid grid-cols-2">
                <TabsTrigger value="oauth">
                  <Sparkles className="h-3 w-3" />
                  OAuth Connect
                </TabsTrigger>
                <TabsTrigger value="direct">
                  <KeyRound className="h-3 w-3" />
                  Direct Key
                </TabsTrigger>
              </TabsList>

              {/* Tab 1: OpenRouter OAuth PKCE */}
              <TabsContent value="oauth" className="mt-3.5 space-y-3.5">
                <div className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-[#0F172A]">
                        OpenRouter OAuth PKCE
                      </p>
                      <p className="text-[11px] text-[#64748B] mt-0.5 leading-relaxed">
                        1-click sign-in unlocks Gemini, GPT, Claude &amp;{' '}
                        <span className="font-mono text-[#0F172A]">$0</span> free
                        models without pasting keys.
                      </p>
                    </div>
                    {llmStatus.provider === 'OPENROUTER_OAUTH' && (
                      <Badge tone="emerald" size="xs">
                        <Check className="h-3 w-3" />
                        Linked
                      </Badge>
                    )}
                  </div>

                  <a
                    href={oauthStartHref}
                    className={cn(
                      'w-full h-9 px-3 rounded-md inline-flex items-center justify-center gap-2 text-xs font-medium transition-colors',
                      llmStatus.provider === 'OPENROUTER_OAUTH'
                        ? 'bg-white border border-[#CBD5E1] text-[#0F172A] hover:bg-[#F1F5F9]'
                        : 'bg-[#0F172A] text-white hover:bg-[#1E293B]',
                    )}
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {llmStatus.provider === 'OPENROUTER_OAUTH'
                      ? 'Reconnect OpenRouter OAuth'
                      : 'Connect LLM with OAuth (OpenRouter)'}
                  </a>
                </div>

                {/* Curated Model Selector */}
                <div>
                  <FieldLabel htmlFor="cp-oauth-model-select">
                    Grounded Review Model
                  </FieldLabel>
                  <Select
                    id="cp-oauth-model-select"
                    value={llmStatus.activeModel}
                    disabled={savingModel}
                    onChange={(e) => void handleModelChange(e.target.value)}
                  >
                    {llmStatus.availableModels.map((model) => (
                      <option key={model.id} value={model.id}>
                        {model.label} ({model.tier}) — {model.id}
                      </option>
                    ))}
                  </Select>
                  <p className="mt-1 text-[11px] text-[#64748B]">
                    Tool-less JSON schema mode (<span className="font-mono">temp=0</span>
                    ) with server-side verbatim quote verification.
                  </p>
                </div>

                {/* Disconnect & Upstream Revoke */}
                {isUserConnected && (
                  <div className="pt-2.5 border-t border-[#E2E8F0] flex items-center justify-between gap-2">
                    <Button
                      variant="outline"
                      size="xs"
                      loading={disconnecting}
                      onClick={() => void handleDisconnect()}
                    >
                      <LogOut className="h-3 w-3" />
                      Disconnect
                    </Button>
                    <a
                      href={llmStatus.revokeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#64748B] hover:text-[#0F172A] transition-colors"
                    >
                      Revoke on OpenRouter
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                )}
              </TabsContent>

              {/* Tab 2: Optional Session-Only Direct API Key */}
              <TabsContent value="direct" className="mt-3.5">
                <form onSubmit={handleSaveDirectKey} className="space-y-3">
                  <div>
                    <FieldLabel htmlFor="cp-direct-provider">
                      Provider
                    </FieldLabel>
                    <Select
                      id="cp-direct-provider"
                      value={directProvider}
                      onChange={(e) =>
                        handleDirectProviderChange(
                          e.target.value as DirectKeyProvider,
                        )
                      }
                    >
                      <option value="openrouter_key">OpenRouter API Key</option>
                      <option value="openai_key">OpenAI Direct Key</option>
                      <option value="anthropic_key">Anthropic Direct Key</option>
                    </Select>
                  </div>

                  <div>
                    <FieldLabel htmlFor="cp-direct-model">Model</FieldLabel>
                    <Select
                      id="cp-direct-model"
                      value={directModel}
                      onChange={(e) => setDirectModel(e.target.value)}
                    >
                      {DIRECT_KEY_MODELS[directProvider].map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div>
                    <FieldLabel htmlFor="cp-direct-apikey" required>
                      Session API Key
                    </FieldLabel>
                    <div className="relative">
                      <Input
                        id="cp-direct-apikey"
                        type={showKey ? 'text' : 'password'}
                        value={directKey}
                        onChange={(e) => setDirectKey(e.target.value)}
                        placeholder={
                          directProvider === 'openrouter_key'
                            ? 'sk-or-v1-...'
                            : directProvider === 'anthropic_key'
                              ? 'sk-ant-...'
                              : 'sk-...'
                        }
                        autoComplete="off"
                        className="pr-9 font-mono text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => setShowKey((s) => !s)}
                        aria-label={showKey ? 'Hide API key' : 'Show API key'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 h-6 w-6 rounded inline-flex items-center justify-center text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                      >
                        {showKey ? (
                          <EyeOff className="h-3.5 w-3.5" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-start gap-2 rounded-md bg-[#F8FAFC] border border-[#E2E8F0] px-2.5 py-2 text-[11px] text-[#475569] leading-relaxed">
                    <Lock className="h-3.5 w-3.5 text-[#059669] shrink-0 mt-0.5" />
                    <span>
                      Stored strictly in an AES-256-GCM encrypted{' '}
                      <span className="font-mono text-[#0F172A]">HttpOnly</span>{' '}
                      session cookie (24h). Never written to the database or
                      browser storage.
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    {isUserConnected ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        loading={disconnecting}
                        onClick={() => void handleDisconnect()}
                      >
                        Clear Session
                      </Button>
                    ) : (
                      <span />
                    )}
                    <Button
                      type="submit"
                      variant="primary"
                      size="sm"
                      loading={savingDirectKey}
                    >
                      Save Session Key
                    </Button>
                  </div>
                </form>
              </TabsContent>
            </Tabs>
          </div>
        </div>
      )}
    </div>
  );
}
