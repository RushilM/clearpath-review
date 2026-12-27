'use client';

import * as React from 'react';
import { usePathname } from 'next/navigation';
import {
  AlertTriangle,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { toast } from 'sonner';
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
import { FieldLabel, Input, Select } from '@/components/ui/input';
import { StatusDot, type StatusDotTone } from '@/components/ui/status-dot';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useWorkspace } from './WorkspaceProvider';

type DirectKeyProvider = 'openrouter_key' | 'openai_key' | 'anthropic_key';

const DIRECT_KEY_MODELS: Record<
  DirectKeyProvider,
  Array<{ id: string; label: string }>
> = {
  openrouter_key: [
    { id: 'google/gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
    { id: 'openrouter/free', label: 'OpenRouter Free Router ($0)' },
    { id: 'openai/gpt-4.1-mini', label: 'GPT-4.1 Mini' },
    { id: 'anthropic/claude-haiku-4.5', label: 'Claude Haiku 4.5' },
    { id: 'anthropic/claude-sonnet-4', label: 'Claude Sonnet 4' },
  ],
  openai_key: [
    { id: 'gpt-4.1-mini', label: 'GPT-4.1 Mini' },
    { id: 'gpt-4.1', label: 'GPT-4.1' },
  ],
  anthropic_key: [
    { id: 'claude-haiku-4-5', label: 'Claude Haiku 4.5' },
    { id: 'claude-sonnet-4-20250514', label: 'Claude Sonnet 4' },
  ],
};

function getEngineStatusSummary(
  mode: string,
  provider: string,
): { tone: StatusDotTone; label: string } {
  if (provider === 'OPENROUTER_OAUTH') {
    return { tone: 'success', label: 'OpenRouter OAuth connected' };
  }
  if (provider === 'OPENROUTER_SESSION_KEY') {
    return { tone: 'success', label: 'Session API key active' };
  }
  if (mode === 'HYBRID_SERVER') {
    return { tone: 'info', label: 'Demo AI review active' };
  }
  if (mode === 'DETERMINISTIC_FALLBACK') {
    return { tone: 'warning', label: 'Built-in rules only (AI paused)' };
  }
  return { tone: 'neutral', label: 'Built-in policy rules active' };
}

export function AiSettingsDialog() {
  const pathname = usePathname();
  const { llmStatus, refreshLlmStatus, aiSettingsOpen, setAiSettingsOpen } =
    useWorkspace();

  const [activeTab, setActiveTab] = React.useState<'oauth' | 'direct'>('oauth');
  const [savingModel, setSavingModel] = React.useState(false);
  const [disconnecting, setDisconnecting] = React.useState(false);

  const [directProvider, setDirectProvider] =
    React.useState<DirectKeyProvider>('openrouter_key');
  const [directKey, setDirectKey] = React.useState('');
  const [directModel, setDirectModel] = React.useState(
    'google/gemini-2.5-flash',
  );
  const [showKey, setShowKey] = React.useState(false);
  const [savingDirectKey, setSavingDirectKey] = React.useState(false);

  const safeReturnTo =
    pathname && pathname.startsWith('/') && !pathname.startsWith('//')
      ? pathname
      : '/queue';

  const oauthStartHref = `/api/oauth/openrouter/start?returnTo=${encodeURIComponent(
    safeReturnTo,
  )}`;

  const isUserConnected =
    llmStatus.provider === 'OPENROUTER_OAUTH' ||
    llmStatus.provider === 'OPENROUTER_SESSION_KEY';

  const statusSummary = getEngineStatusSummary(
    llmStatus.mode,
    llmStatus.provider,
  );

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
        toast.error('Could not update model', {
          description: err.error || `Server returned HTTP ${res.status}`,
        });
        return;
      }
      await refreshLlmStatus();
      toast.success('Review model updated', {
        description: nextModel,
      });
    } catch {
      toast.error('Model update failed', {
        description: 'Could not reach configuration endpoint.',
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
        toast.error('Could not disconnect session', {
          description: `Server returned HTTP ${res.status}`,
        });
        return;
      }
      await refreshLlmStatus();
      toast.info('AI session disconnected', {
        description: 'Built-in compliance rules remain active.',
      });
    } catch {
      toast.error('Disconnect failed', {
        description: 'Could not reach OAuth disconnect endpoint.',
      });
    } finally {
      setDisconnecting(false);
    }
  };

  const handleDirectProviderChange = (provider: DirectKeyProvider) => {
    setDirectProvider(provider);
    setDirectModel(DIRECT_KEY_MODELS[provider]?.[0]?.id ?? '');
  };

  const handleSaveDirectKey = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = directKey.trim();
    if (!trimmed) {
      toast.warning('API key required', {
        description: 'Paste a session key or connect via OpenRouter OAuth.',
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
        toast.error('Could not save session key', {
          description: err.error || `Server returned HTTP ${res.status}`,
        });
        return;
      }
      setDirectKey('');
      await refreshLlmStatus();
      toast.success('Session API key saved', {
        description: 'Stored in an encrypted HttpOnly session cookie.',
      });
    } catch {
      toast.error('Could not save session key', {
        description: 'Unable to reach configuration endpoint.',
      });
    } finally {
      setSavingDirectKey(false);
    }
  };

  return (
    <Dialog open={aiSettingsOpen} onOpenChange={setAiSettingsOpen}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>AI engine settings</DialogTitle>
          <DialogDescription>
            Built-in statutory rules run automatically on every scan. Connect
            OpenRouter to enable optional semantic second-pass review.
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-4">
          {/* Quiet single-line status summary */}
          <div className="rounded-lg border border-line bg-canvas px-3.5 py-2.5 flex items-center justify-between gap-3">
            <StatusDot
              tone={statusSummary.tone}
              label={statusSummary.label}
              emphasis={isUserConnected ? 'semantic' : 'default'}
            />
            <div className="flex items-center gap-2 text-xs text-ink-tertiary tabular-nums">
              {typeof llmStatus.creditLimitRemaining === 'number' && (
                <span>${llmStatus.creditLimitRemaining.toFixed(2)} left</span>
              )}
              {llmStatus.provider === 'SERVER_DEMO' &&
                typeof llmStatus.serverDemoRemainingThisHour === 'number' && (
                  <span>{llmStatus.serverDemoRemainingThisHour}/30 hr</span>
                )}
              {llmStatus.isFreeTier && <span>Free tier</span>}
            </div>
          </div>

          {llmStatus.degradedReason && (
            <div className="flex items-start gap-2 rounded-lg bg-warning-bg border border-warning-border px-3 py-2 text-xs text-warning-text">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-warning" />
              <span>{llmStatus.degradedReason}</span>
            </div>
          )}

          <Tabs
            variant="pill"
            value={activeTab}
            onValueChange={(v) => setActiveTab(v as 'oauth' | 'direct')}
          >
            <TabsList className="w-full grid grid-cols-2">
              <TabsTrigger value="oauth">
                <Sparkles className="h-3.5 w-3.5" />
                OpenRouter OAuth
              </TabsTrigger>
              <TabsTrigger value="direct">
                <KeyRound className="h-3.5 w-3.5" />
                Direct API key
              </TabsTrigger>
            </TabsList>

            <TabsContent value="oauth" className="mt-4 space-y-4">
              <div className="rounded-lg border border-line bg-canvas p-3.5 space-y-3">
                <div>
                  <p className="text-[13px] font-medium text-ink">
                    Connect with OpenRouter
                  </p>
                  <p className="text-xs text-ink-tertiary mt-0.5 leading-relaxed">
                    Sign in once with OAuth PKCE to use Gemini, GPT, Claude, or
                    zero-cost OpenRouter models without copying keys.
                  </p>
                </div>

                <a
                  href={oauthStartHref}
                  className={cn(
                    'w-full h-8 px-3 rounded-md inline-flex items-center justify-center gap-2 text-[13px] font-medium transition-colors duration-100',
                    llmStatus.provider === 'OPENROUTER_OAUTH'
                      ? 'bg-surface border border-line text-ink hover:bg-surface-hover'
                      : 'bg-primary text-surface hover:bg-primary-hover',
                  )}
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {llmStatus.provider === 'OPENROUTER_OAUTH'
                    ? 'Reconnect OpenRouter'
                    : 'Connect with OpenRouter'}
                </a>
              </div>

              <div>
                <FieldLabel htmlFor="cp-ai-model-select">
                  Second-pass review model
                </FieldLabel>
                <Select
                  id="cp-ai-model-select"
                  value={llmStatus.activeModel}
                  disabled={savingModel || !isUserConnected}
                  onChange={(e) => void handleModelChange(e.target.value)}
                >
                  {llmStatus.availableModels.map((model) => (
                    <option key={model.id} value={model.id}>
                      {model.label} — {model.description}
                    </option>
                  ))}
                </Select>
                <p className="mt-1.5 text-[11.5px] text-ink-tertiary">
                  {isUserConnected
                    ? 'Every AI suggestion is verified verbatim against submitted copy.'
                    : 'Connect OpenRouter or save a session key to customize the model.'}
                </p>
              </div>

              {isUserConnected && (
                <div className="pt-3 border-t border-line-subtle flex items-center justify-between gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    loading={disconnecting}
                    onClick={() => void handleDisconnect()}
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Disconnect
                  </Button>
                  <a
                    href={llmStatus.revokeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-medium text-ink-tertiary hover:text-ink transition-colors duration-100"
                  >
                    Manage keys on OpenRouter
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              )}
            </TabsContent>

            <TabsContent value="direct" className="mt-4">
              <form onSubmit={handleSaveDirectKey} className="space-y-3.5">
                <div>
                  <FieldLabel htmlFor="cp-direct-provider">Provider</FieldLabel>
                  <Select
                    id="cp-direct-provider"
                    value={directProvider}
                    onChange={(e) =>
                      handleDirectProviderChange(
                        e.target.value as DirectKeyProvider,
                      )
                    }
                  >
                    <option value="openrouter_key">OpenRouter</option>
                    <option value="openai_key">OpenAI</option>
                    <option value="anthropic_key">Anthropic</option>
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
                    Session API key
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
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 h-6 w-6 rounded inline-flex items-center justify-center text-ink-tertiary hover:text-ink cursor-pointer"
                    >
                      {showKey ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="flex items-start gap-2 rounded-lg bg-canvas border border-line px-3 py-2 text-xs text-ink-secondary">
                  <Lock className="h-3.5 w-3.5 text-ink-tertiary shrink-0 mt-0.5" />
                  <span>
                    Sealed in an encrypted HttpOnly session cookie for 24 hours.
                    Never written to the database or browser storage.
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
                      Clear session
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
                    Save session key
                  </Button>
                </div>
              </form>
            </TabsContent>
          </Tabs>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
