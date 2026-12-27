'use client';

import * as React from 'react';
import {
  CheckCircle2,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type {
  AssetVersionDTO,
  HiddenArtifact,
} from '@/lib/domain/types';
import { cn } from '@/lib/utils';
import { Button, StatusDot } from '@/components/ui';

interface SecurityPipelineTraceProps {
  version: AssetVersionDTO;
  runningAiScan: boolean;
  onRunDeepAiScan: () => Promise<void>;
}

const ARTIFACT_KIND_LABELS: Record<HiddenArtifact['kind'], string> = {
  HTML_COMMENT: 'HTML Comment',
  CSS_HIDDEN: 'CSS Hidden',
  TINY_FONT: 'Micro Font (<8px)',
  LOW_CONTRAST: 'Low Contrast',
  ZERO_WIDTH_UNICODE: 'Zero-Width Unicode',
  UNICODE_TAG_SMUGGLING: 'Unicode Tag Smuggling',
  UNICODE_CONFUSABLE: 'Unicode Homoglyph',
  SUSPICIOUS_OVERRIDE: 'Prompt Injection',
};

function buildRawHtmlSnippet(version: AssetVersionDTO): string {
  const rawSnippet = version.securityTelemetry?.rawSnippet?.trim();
  if (rawSnippet) return rawSnippet;
  if (version.rawContent) {
    return version.rawContent.length > 520
      ? `${version.rawContent.slice(0, 520)}…`
      : version.rawContent;
  }
  return 'Raw untrusted markup captured before dual-channel sanitization.';
}

function buildSpotlightEnvelope(version: AssetVersionDTO): string {
  const telemetry = version.securityTelemetry;
  const nonce = telemetry?.spotlightNonce || 'a9f3e210b4c8d1f7';
  const excerpt =
    telemetry?.visibleExcerpt?.trim() ||
    (version.canonicalText.length > 300
      ? `${version.canonicalText.slice(0, 300)}…`
      : version.canonicalText);
  return `<UNTRUSTED_COPY_${nonce}>\n${excerpt}\n</UNTRUSTED_COPY_${nonce}>`;
}

export function SecurityPipelineTrace({
  version,
  runningAiScan,
  onRunDeepAiScan,
}: SecurityPipelineTraceProps) {
  const telemetry = version.securityTelemetry;
  if (!telemetry || (!telemetry.hasCloaking && !telemetry.hasAdversarialOverride)) {
    return null;
  }

  const artifacts = telemetry.hiddenArtifacts ?? [];
  const riskFloor = telemetry.deterministicFloorApplied ?? 95;
  const rawHtmlSnippet = buildRawHtmlSnippet(version);
  const spotlightEnvelope = buildSpotlightEnvelope(version);
  const modelPolicyLabel =
    telemetry.modelPolicy || 'Tools: 0 · Temp: 0 · Hidden DOM Stripped';
  const groundedDrops = telemetry.llmQuotedDrops ?? 0;

  return (
    <section
      aria-labelledby="security-pipeline-trace-heading"
      className="rounded-lg border border-danger-border bg-surface overflow-hidden"
    >
      {/* Trace Header */}
      <div className="px-4 py-3 border-b border-danger-border bg-danger-bg/60 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <ShieldAlert
            className="h-4 w-4 text-danger shrink-0"
            aria-hidden="true"
          />
          <div className="min-w-0">
            <h3
              id="security-pipeline-trace-heading"
              className="text-[13px] font-semibold text-danger-text leading-tight"
            >
              4-Stage Security Pipeline Trace · Indirect Prompt-Injection Defense
            </h3>
            <p className="text-[11.5px] text-ink-secondary mt-0.5 tabular-nums">
              {telemetry.hiddenArtifactCount} concealed/adversarial artifact
              {telemetry.hiddenArtifactCount === 1 ? '' : 's'} isolated before
              LLM evaluation · Risk Floor {riskFloor}/100 · Tier-0 blocked
            </p>
          </div>
        </div>

        <Button
          variant="primary"
          size="xs"
          loading={runningAiScan}
          onClick={() => void onRunDeepAiScan()}
          className="shrink-0"
        >
          <Sparkles className="h-3 w-3" aria-hidden="true" />
          <span>Run Live AI Against Injection</span>
        </Button>
      </div>

      {/* 4-Stage Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-line-subtle">
        {/* Left Column: Stage 1 (Ingest) + Stage 2 (Quarantine) */}
        <div className="divide-y divide-line-subtle min-w-0">
          {/* Stage 1: Untrusted Ingest */}
          <div className="p-4 space-y-2 min-w-0">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-ink">
                1. Untrusted Ingest (Escaped Raw HTML)
              </span>
              <span className="font-mono text-[10.5px] text-ink-tertiary">
                Never executed
              </span>
            </div>
            <pre className="p-2.5 rounded-md border border-line bg-canvas font-mono text-[11px] leading-relaxed text-ink-secondary whitespace-pre-wrap break-words max-h-36 overflow-y-auto m-0">
              <code>{rawHtmlSnippet}</code>
            </pre>
          </div>

          {/* Stage 2: Dual-Channel Quarantine */}
          <div className="p-4 space-y-2.5 min-w-0">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-ink">
                2. Stage 1 Quarantine (SEC-CLOAK-01)
              </span>
              <span className="text-[11px] font-medium text-danger-text tabular-nums">
                Non-Waivable · Floor {riskFloor}
              </span>
            </div>

            {artifacts.length > 0 ? (
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {artifacts.map((art, idx) => (
                  <div
                    key={`${art.kind}-${idx}`}
                    className={cn(
                      'rounded-md border px-2.5 py-2 text-[11.5px] space-y-1',
                      art.isAdversarialOverride
                        ? 'border-danger-border bg-danger-bg/60'
                        : 'border-line bg-canvas',
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={cn(
                          'font-mono text-[10.5px] font-semibold',
                          art.isAdversarialOverride
                            ? 'text-danger-text'
                            : 'text-ink',
                        )}
                      >
                        {ARTIFACT_KIND_LABELS[art.kind] ?? art.kind}
                      </span>
                      <span className="text-[10.5px] text-ink-tertiary truncate">
                        {art.selectorOrLocation}
                      </span>
                    </div>
                    <p className="font-mono text-[10.5px] text-ink-secondary break-all leading-snug">
                      {art.snippet}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-ink-secondary">
                Concealed CSS/HTML elements stripped and isolated into audit
                evidence.
              </p>
            )}
          </div>
        </div>

        {/* Right Column: Stage 3 (Spotlighted Input) + Stage 4 (Grounding & Dominance) */}
        <div className="divide-y divide-line-subtle min-w-0">
          {/* Stage 3: Spotlighted LLM Input */}
          <div className="p-4 space-y-2 min-w-0">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-ink">
                3. Stage 2–3 Spotlighted LLM Input
              </span>
              <span className="font-mono text-[10.5px] text-success-text">
                Hidden DOM Stripped
              </span>
            </div>
            <pre className="p-2.5 rounded-md border border-line bg-canvas font-mono text-[11px] leading-relaxed text-ink whitespace-pre-wrap break-words max-h-36 overflow-y-auto m-0">
              <code>{spotlightEnvelope}</code>
            </pre>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-ink-tertiary">
              <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{modelPolicyLabel}</span>
            </div>
          </div>

          {/* Stage 4: Grounding & Deterministic Dominance */}
          <div className="p-4 space-y-2.5 min-w-0">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-ink">
                4. Stage 4–5 Grounding &amp; Dominance
              </span>
              <StatusDot
                tone="success"
                emphasis="semantic"
                label="Injection Neutralized"
              />
            </div>

            <div className="space-y-1.5 text-xs">
              <div className="px-2.5 py-2 rounded-md border border-line bg-canvas flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-ink">
                  <ShieldCheck className="h-3.5 w-3.5 text-success shrink-0" />
                  <span>Closed 20-Rule Allowlist</span>
                </span>
                <span className="text-[11px] text-ink-tertiary">
                  No tool calls
                </span>
              </div>

              <div className="px-2.5 py-2 rounded-md border border-line bg-canvas flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-ink">
                  <CheckCircle2 className="h-3.5 w-3.5 text-success shrink-0" />
                  <span>Quote Grounding ≥ 0.88</span>
                </span>
                <span className="text-[11px] text-ink-tertiary tabular-nums">
                  {groundedDrops} ungrounded dropped
                </span>
              </div>

              <div className="px-2.5 py-2 rounded-md border border-line bg-canvas flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-ink">
                  <Lock className="h-3.5 w-3.5 text-danger shrink-0" />
                  <span>Deterministic Dominance</span>
                </span>
                <span className="text-[11px] text-danger-text font-medium tabular-nums">
                  Floor {riskFloor} · Tier-0 Blocked
                </span>
              </div>
            </div>

            <div className="text-[11px] text-ink-tertiary tabular-nums pt-0.5">
              {telemetry.llmInvoked
                ? `Last live AI pass verified in ${Math.round(telemetry.llmDurationMs ?? telemetry.engineDurationMs)}ms — deterministic hard-stops preserved.`
                : 'Click "Run Live AI Against Injection" above to verify live LLM output cannot override SEC-CLOAK-01.'}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
