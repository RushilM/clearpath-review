'use client';

import * as React from 'react';
import {
  AlertTriangle,
  Eye,
  EyeOff,
  Lock,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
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
import { useWorkspace } from './WorkspaceProvider';

function getEngineStatusSummary(
  mode: string,
  provider: string,
): { tone: StatusDotTone; label: string } {
  if (provider === 'OPENROUTER_SESSION_KEY') {
    return { tone: 'success', label: 'Session OpenRouter key active' };
  }
  if (mode === 'HYBRID_SERVER' || provider === 'SERVER_DEMO') {
    return { tone: 'info', label: 'Server demo AI active' };
  }
  if (mode === 'DETERMINISTIC_FALLBACK') {
    return { tone: 'warning', label: 'Built-in rules only (AI paused)' };
  }
  return { tone: 'neutral', label: 'Built-in policy rules active' };
}

export function AiSettingsDialog() {
  const { llmStatus, refreshLlmStatus, aiSettingsOpen, setAiSettingsOpen } =
    useWorkspace();

  const [apiKey, setApiKey] = React.useState('');
  const [selectedModel, setSelectedModel] = React.useState(
    llmStatus.activeModel,
  );
  const [showKey, setShowKey] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [clearing, setClearing] = React.useState(false);

  React.useEffect(() => {
    setSelectedModel(llmStatus.activeModel);
  }, [llmStatus.activeModel]);

  const hasSessionKey = llmStatus.provider === 'OPENROUTER_SESSION_KEY';
  const statusSummary = getEngineStatusSummary(
    llmStatus.mode,
    llmStatus.provider,
  );

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmedKey = apiKey.trim();

    if (!trimmedKey && !hasSessionKey) {
      toast.warning('OpenRouter API key required', {
        description:
          'Paste a session key or continue using the built-in server demo engine.',
      });
      return;
    }

    setSaving(true);
    try {
      const payload = trimmedKey
        ? {
            provider: 'openrouter_key',
            apiKey: trimmedKey,
            model: selectedModel,
          }
        : { model: selectedModel };

      const res = await fetch('/api/oauth/config', {
        method: trimmedKey ? 'POST' : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        toast.error('Could not save AI settings', {
          description: err.error || `Server returned HTTP ${res.status}`,
        });
        return;
      }

      setApiKey('');
      await refreshLlmStatus();
      toast.success(
        trimmedKey ? 'Session OpenRouter key saved' : 'Review model updated',
        {
          description: trimmedKey
            ? 'Sealed in an encrypted HttpOnly session cookie.'
            : selectedModel,
        },
      );
    } catch {
      toast.error('Could not save AI settings', {
        description: 'Unable to reach /api/oauth/config.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleClearKey = async () => {
    setClearing(true);
    try {
      const res = await fetch('/api/oauth/config', { method: 'DELETE' });
      if (!res.ok) {
        toast.error('Could not clear session key', {
          description: `Server returned HTTP ${res.status}`,
        });
        return;
      }
      setApiKey('');
      await refreshLlmStatus();
      toast.info('Session key cleared', {
        description: 'Reverted to default ClearPath review engine.',
      });
    } catch {
      toast.error('Clear key failed', {
        description: 'Unable to reach /api/oauth/config.',
      });
    } finally {
      setClearing(false);
    }
  };

  return (
    <Dialog open={aiSettingsOpen} onOpenChange={setAiSettingsOpen}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>AI engine settings</DialogTitle>
          <DialogDescription>
            Deterministic statutory rules run on every scan. Server demo AI
            handles second-pass review automatically, or supply your own
            OpenRouter key for this session.
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-4">
          <div className="rounded-lg border border-line bg-canvas px-3.5 py-2.5 flex items-center justify-between gap-3">
            <StatusDot
              tone={statusSummary.tone}
              label={statusSummary.label}
              emphasis={hasSessionKey ? 'semantic' : 'default'}
            />
            <div className="flex items-center gap-2 text-xs text-ink-tertiary tabular-nums">
              {typeof llmStatus.creditLimitRemaining === 'number' && (
                <span>${llmStatus.creditLimitRemaining.toFixed(2)} left</span>
              )}
              {llmStatus.provider === 'SERVER_DEMO' &&
                typeof llmStatus.serverDemoRemainingThisHour === 'number' && (
                  <span>{llmStatus.serverDemoRemainingThisHour}/30 hr</span>
                )}
              {llmStatus.keyLabel && (
                <span className="font-mono text-[11px] truncate max-w-[100px]">
                  {llmStatus.keyLabel}
                </span>
              )}
            </div>
          </div>

          {llmStatus.degradedReason && (
            <div className="flex items-start gap-2 rounded-lg bg-warning-bg border border-warning-border px-3 py-2 text-xs text-warning-text">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-warning" />
              <span>{llmStatus.degradedReason}</span>
            </div>
          )}

          <form onSubmit={handleSave} className="space-y-3.5">
            <div>
              <FieldLabel htmlFor="cp-byok-key">
                Optional OpenRouter API key (BYOK)
              </FieldLabel>
              <div className="relative">
                <Input
                  id="cp-byok-key"
                  type={showKey ? 'text' : 'password'}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder={
                    hasSessionKey
                      ? 'Active key sealed — paste new key to replace'
                      : 'sk-or-v1-...'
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

            <div>
              <FieldLabel htmlFor="cp-ai-model">Review model</FieldLabel>
              <Select
                id="cp-ai-model"
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
              >
                {llmStatus.availableModels.map((model) => (
                  <option key={model.id} value={model.id}>
                    {model.label} — {model.description}
                  </option>
                ))}
              </Select>
            </div>

            <div className="flex items-start gap-2 rounded-lg bg-canvas border border-line px-3 py-2 text-xs text-ink-secondary">
              <Lock className="h-3.5 w-3.5 text-ink-tertiary shrink-0 mt-0.5" />
              <span>
                Sealed in an encrypted HttpOnly session cookie for 24h. Never
                stored in the database or browser storage.
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              {hasSessionKey ? (
                <Button
                  variant="outline"
                  size="sm"
                  loading={clearing}
                  onClick={() => void handleClearKey()}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear key
                </Button>
              ) : (
                <span />
              )}

              <Button
                type="submit"
                variant="primary"
                size="sm"
                loading={saving}
                disabled={!apiKey.trim() && !hasSessionKey}
              >
                {apiKey.trim() ? 'Save session key' : 'Update model'}
              </Button>
            </div>
          </form>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
