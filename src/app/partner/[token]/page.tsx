'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Lock,
  Send,
  ShieldCheck,
  Wand2,
} from 'lucide-react';
import {
  CLEARPATH_ENTITY,
  Channel,
  ContentFormat,
  DRIFT_TYPE_LABELS,
  PARTNER_COMP_MODEL_LABELS,
  PRODUCT_LABELS,
  SEVERITY_RANK,
  type Severity,
} from '@/lib/domain/enums';
import type {
  AnalyzeResultDTO,
  PartnerPortalDTO,
  PartnerPortalPlacementDTO,
} from '@/lib/domain/types';
import { cn, formatAprRange, formatRelativeTime, shortHash } from '@/lib/utils';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  FieldLabel,
  Input,
  ProductBadge,
  SeverityBadge,
  StatusBadge,
  Textarea,
  useToast,
} from '@/components/ui';

interface SubmissionConfirmation {
  assetId: string;
  assetCode: string;
  newVersionNumber: number;
  contentSha256?: string;
  riskScore?: number;
  submittedAt: string;
}

export default function ScopedPartnerPortalPage() {
  const params = useParams<{ token: string }>();
  const token = typeof params?.token === 'string' ? params.token : '';
  const { toast } = useToast();

  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [portal, setPortal] = React.useState<PartnerPortalDTO | null>(null);

  const [selectedAssetId, setSelectedAssetId] = React.useState<string | null>(
    null,
  );
  const [draftCopy, setDraftCopy] = React.useState('');
  const [submitterEmail, setSubmitterEmail] = React.useState('');
  const [submitNote, setSubmitNote] = React.useState('');

  const [liveAnalysis, setLiveAnalysis] =
    React.useState<AnalyzeResultDTO | null>(null);
  const [liveAnalysisAssetId, setLiveAnalysisAssetId] = React.useState<
    string | null
  >(null);
  const lastAnalyzedAssetIdRef = React.useRef<string | null>(null);
  const [analyzing, setAnalyzing] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [confirmation, setConfirmation] =
    React.useState<SubmissionConfirmation | null>(null);

  const loadPortal = React.useCallback(
    async (signal?: AbortSignal) => {
      if (!token) return;
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/partner/${encodeURIComponent(token)}`, {
          cache: 'no-store',
          signal,
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          throw new Error(
            body.error ||
              (res.status === 404
                ? 'This partner compliance link is invalid or expired.'
                : `Unable to load partner portal (HTTP ${res.status})`),
          );
        }
        const data = (await res.json()) as PartnerPortalDTO;
        setPortal(data);
        const firstPlacement = data.placements[0] ?? null;
        if (firstPlacement) {
          setSelectedAssetId((prev) =>
            prev && data.placements.some((p) => p.assetId === prev)
              ? prev
              : firstPlacement.assetId,
          );
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to load scoped partner portal.',
        );
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [token],
  );

  React.useEffect(() => {
    const controller = new AbortController();
    void loadPortal(controller.signal);
    return () => controller.abort();
  }, [loadPortal]);

  const activePlacement: PartnerPortalPlacementDTO | null = React.useMemo(() => {
    if (!portal) return null;
    return (
      portal.placements.find((p) => p.assetId === selectedAssetId) ??
      portal.placements[0] ??
      null
    );
  }, [portal, selectedAssetId]);

  const activeAssetId = activePlacement?.assetId ?? null;
  const activeVersionNumber = activePlacement?.currentVersionNumber ?? null;
  const activeCurrentCopy = activePlacement?.currentCopy ?? '';
  const lastSyncedPlacementKeyRef = React.useRef<string | null>(null);

  // Seed editor copy whenever the selected placement or its server version changes
  React.useEffect(() => {
    if (!activeAssetId || activeVersionNumber === null) return;
    const key = `${activeAssetId}:${activeVersionNumber}`;
    if (lastSyncedPlacementKeyRef.current === key) return;
    lastSyncedPlacementKeyRef.current = key;
    setDraftCopy(activeCurrentCopy);
    setLiveAnalysis(null);
    setLiveAnalysisAssetId(null);
    lastAnalyzedAssetIdRef.current = null;
    setConfirmation(null);
  }, [activeAssetId, activeVersionNumber, activeCurrentCopy]);

  // Run Pre-Flight immediately on placement load (0ms) and debounced (250ms) on edits
  const activeProduct = activePlacement?.product ?? null;
  const activeTitle = activePlacement?.title ?? '';
  const partnerId = portal?.partner.id ?? null;

  React.useEffect(() => {
    if (!partnerId || !activeAssetId || !activeProduct || !draftCopy.trim()) {
      setLiveAnalysis(null);
      setLiveAnalysisAssetId(null);
      lastAnalyzedAssetIdRef.current = null;
      return;
    }

    const controller = new AbortController();
    const isInitialScan = lastAnalyzedAssetIdRef.current !== activeAssetId;
    const delayMs = isInitialScan ? 0 : 250;

    setAnalyzing(true);
    const timer = setTimeout(async () => {
      try {
        const isHtml =
          /<\/?(?:div|span|p|html|body|section|footer|table)\b/i.test(
            draftCopy,
          );
        const res = await fetch('/api/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            mode: 'preflight',
            product: activeProduct,
            channel: Channel.AFFILIATE_PAGE,
            contentFormat: isHtml
              ? ContentFormat.HTML
              : ContentFormat.PLAIN_TEXT,
            rawContent: draftCopy,
            title: activeTitle,
            affiliatePartnerId: partnerId,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as AnalyzeResultDTO;
          lastAnalyzedAssetIdRef.current = activeAssetId;
          setLiveAnalysis(data);
          setLiveAnalysisAssetId(activeAssetId);
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
      } finally {
        if (!controller.signal.aborted) {
          setAnalyzing(false);
        }
      }
    }, delayMs);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [partnerId, activeAssetId, activeProduct, activeTitle, draftCopy]);

  const handleApplyFix = (
    exactQuote: string | null,
    suggestedRewrite: string | null,
  ) => {
    if (!suggestedRewrite) return;
    if (
      exactQuote &&
      draftCopy.toLowerCase().includes(exactQuote.toLowerCase())
    ) {
      const idx = draftCopy.toLowerCase().indexOf(exactQuote.toLowerCase());
      setDraftCopy(
        draftCopy.slice(0, idx) +
          suggestedRewrite +
          draftCopy.slice(idx + exactQuote.length),
      );
    } else if (
      !draftCopy
        .toLowerCase()
        .includes(suggestedRewrite.toLowerCase().slice(0, 32))
    ) {
      setDraftCopy((prev) =>
        prev.trim() ? `${prev.trim()}\n\n${suggestedRewrite}` : suggestedRewrite,
      );
    }
  };

  const handleSubmitUpdatedCopy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePlacement || !draftCopy.trim()) return;
    setSubmitting(true);
    try {
      const res = await fetch(
        `/api/partner/${encodeURIComponent(token)}/submit`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            assetId: activePlacement.assetId,
            updatedCopy: draftCopy.trim(),
            submittedByEmail: submitterEmail.trim() || undefined,
            note: submitNote.trim() || undefined,
          }),
        },
      );

      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(
          body.error || `Submission failed (HTTP ${res.status})`,
        );
      }

      const data = (await res.json()) as {
        assetId?: string;
        assetCode?: string;
        versionNumber?: number;
        newVersionNumber?: number;
        contentSha256?: string;
        riskScore?: number;
        submittedAt?: string;
      };

      setConfirmation({
        assetId: data.assetId ?? activePlacement.assetId,
        assetCode: data.assetCode ?? activePlacement.assetCode,
        newVersionNumber:
          data.newVersionNumber ??
          data.versionNumber ??
          activePlacement.currentVersionNumber + 1,
        contentSha256: data.contentSha256,
        riskScore: data.riskScore ?? liveAnalysis?.riskScore,
        submittedAt: data.submittedAt ?? new Date().toISOString(),
      });

      toast({
        title: 'Updated copy submitted to ClearPath Compliance',
        description: `Created immutable v${
          data.newVersionNumber ??
          data.versionNumber ??
          activePlacement.currentVersionNumber + 1
        } for re-verification.`,
        variant: 'success',
      });

      await loadPortal();
    } catch (err) {
      toast({
        title: 'Failed to submit updated copy',
        description:
          err instanceof Error ? err.message : 'Unable to submit update.',
        variant: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const hasFreshLiveAnalysis =
    liveAnalysis !== null && liveAnalysisAssetId === activeAssetId;

  const displayedFindings = React.useMemo(() => {
    const sourceFindings = hasFreshLiveAnalysis
      ? liveAnalysis.findings
      : activePlacement?.openFindings ?? [];
    return [...sourceFindings].sort(
      (a, b) =>
        SEVERITY_RANK[b.severity as Severity] -
        SEVERITY_RANK[a.severity as Severity],
    );
  }, [hasFreshLiveAnalysis, liveAnalysis, activePlacement]);

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] flex flex-col">
      {/* Subtle Evaluator Breadcrumb Strip */}
      <div className="bg-[#0F172A] text-[#CBD5E1] px-4 py-1.5 text-[11px] flex items-center justify-between gap-3">
        <Link
          href="/affiliates"
          className="inline-flex items-center gap-1.5 text-white hover:text-[#93C5FD] font-medium transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Internal ClearPath Demo
        </Link>
        <div className="font-mono text-[10.5px] text-[#94A3B8] truncate">
          External Scoped Partner Session · token:{' '}
          <span className="text-[#E2E8F0]">{token || '—'}</span>
        </div>
      </div>

      {/* Standalone Partner Header (Zero Internal ClearPath Sidebar!) */}
      <header className="bg-white border-b border-[#E2E8F0] px-4 lg:px-8 py-4">
        <div className="max-w-[1180px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="h-9 w-9 rounded-lg bg-[#0F172A] text-white inline-flex items-center justify-center shrink-0">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div>
              <div className="text-[15px] font-semibold tracking-tight text-[#0F172A]">
                ClearPath Partner Compliance Portal
              </div>
              <div className="text-xs text-[#64748B]">
                {CLEARPATH_ENTITY.legalName} ·{' '}
                <span className="font-mono">{CLEARPATH_ENTITY.nmlsLabel}</span>
              </div>
            </div>
          </div>

          <Badge tone="emerald" size="md" className="px-3">
            <Lock className="h-3.5 w-3.5" />
            Scoped External Link · No Internal Queue Access
          </Badge>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[1180px] w-full mx-auto px-4 lg:px-8 py-6 space-y-5">
        {loading ? (
          <div className="space-y-4">
            <div className="h-24 rounded-lg bg-white border border-[#E2E8F0] animate-pulse" />
            <div className="h-96 rounded-lg bg-white border border-[#E2E8F0] animate-pulse" />
          </div>
        ) : error || !portal ? (
          <Card className="border-[#FECACA]">
            <CardContent className="py-10 text-center space-y-3">
              <AlertTriangle className="h-7 w-7 text-[#DC2626] mx-auto" />
              <div className="text-sm font-semibold text-[#0F172A]">
                Unable to open partner remediation link
              </div>
              <p className="text-xs text-[#64748B] max-w-md mx-auto">
                {error || 'This scoped partner link could not be found.'}
              </p>
              <Link
                href="/affiliates"
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-[#0F172A] text-white text-xs font-medium hover:bg-[#1E293B]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Return to ClearPath Affiliates &amp; Drift
              </Link>
            </CardContent>
          </Card>
        ) : (
          <>
            {/* Partner Identity + Live Rate Card Truth Strip */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <Card className="lg:col-span-5">
                <CardContent className="py-4 px-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                        Authenticated Publisher
                      </div>
                      <h1 className="text-base font-semibold text-[#0F172A] mt-0.5">
                        {portal.partner.name}
                      </h1>
                      <div className="font-mono text-xs text-[#64748B]">
                        {portal.partner.domain} ·{' '}
                        {PARTNER_COMP_MODEL_LABELS[portal.partner.compModel]}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-[10.5px] font-medium uppercase tracking-wider text-[#64748B]">
                        Partner Health
                      </div>
                      <div
                        className={cn(
                          'font-mono text-xl font-bold tabular-nums',
                          portal.partner.complianceScore >= 80
                            ? 'text-[#047857]'
                            : portal.partner.complianceScore >= 50
                              ? 'text-[#B45309]'
                              : 'text-[#B91C1C]',
                        )}
                      >
                        {portal.partner.complianceScore}/100
                      </div>
                    </div>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[#E2E8F0] overflow-hidden">
                    <div
                      className={cn(
                        'h-full rounded-full',
                        portal.partner.complianceScore >= 80
                          ? 'bg-[#059669]'
                          : portal.partner.complianceScore >= 50
                            ? 'bg-[#D97706]'
                            : 'bg-[#DC2626]',
                      )}
                      style={{
                        width: `${Math.max(4, portal.partner.complianceScore)}%`,
                      }}
                    />
                  </div>
                </CardContent>
              </Card>

              {/* Current Approved Rate Card Reference */}
              <Card className="lg:col-span-7">
                <CardHeader className="py-2.5">
                  <CardTitle className="text-xs">
                    ClearPath Live Approved Rate Card (Authoritative Reference)
                  </CardTitle>
                  <Badge tone="neutral" size="xs">
                    Must Match Exactly
                  </Badge>
                </CardHeader>
                <CardContent className="py-3 px-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {portal.activeRateCards.map((rc) => (
                      <div
                        key={rc.id}
                        className="p-2.5 rounded-md bg-[#F8FAFC] border border-[#E2E8F0] space-y-1"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[11px] font-semibold text-[#0F172A] truncate">
                            {PRODUCT_LABELS[rc.product]}
                          </span>
                          <span className="font-mono text-[10px] text-[#64748B]">
                            v{rc.version}
                          </span>
                        </div>
                        <div className="font-mono text-xs font-semibold text-[#0F172A] tabular-nums">
                          {rc.introApr !== null && rc.introMonths
                            ? `${rc.introApr}% Intro (${rc.introMonths}m)`
                            : formatAprRange(rc.minApr, rc.maxApr)}
                        </div>
                        <div className="text-[10.5px] text-[#64748B] line-clamp-2">
                          {rc.repExampleText}
                        </div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* Submission Confirmation Banner */}
            {confirmation && (
              <Card className="border-[#A7F3D0] bg-[#ECFDF5]">
                <CardContent className="py-3.5 px-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="h-5 w-5 text-[#059669] shrink-0 mt-0.5" />
                    <div>
                      <div className="text-[13px] font-semibold text-[#065F46]">
                        Remediation Submitted — {confirmation.assetCode} v
                        {confirmation.newVersionNumber}
                      </div>
                      <p className="text-xs text-[#047857] mt-0.5">
                        ClearPath Compliance has received your updated placement
                        copy and queued it for rapid delta re-verification.
                        {confirmation.contentSha256 && (
                          <>
                            {' '}
                            Receipt SHA-256:{' '}
                            <span className="font-mono">
                              {shortHash(confirmation.contentSha256, 12)}
                            </span>
                          </>
                        )}
                      </p>
                    </div>
                  </div>
                  <Link
                    href={`/assets/${encodeURIComponent(confirmation.assetId)}`}
                    className="h-8 px-3 rounded-md bg-white border border-[#A7F3D0] text-xs font-medium text-[#065F46] hover:bg-[#ECFDF5] inline-flex items-center gap-1.5"
                  >
                    Inspect in ClearPath Workbench →
                  </Link>
                </CardContent>
              </Card>
            )}

            {/* Flagged / Active Placements */}
            {portal.placements.length === 0 ? (
              <Card>
                <CardContent className="py-12 text-center space-y-2">
                  <CheckCircle2 className="h-7 w-7 text-[#059669] mx-auto" />
                  <div className="text-sm font-semibold text-[#0F172A]">
                    All placements are compliant
                  </div>
                  <p className="text-xs text-[#64748B]">
                    There are currently no flagged placements requiring
                    remediation for {portal.partner.name}.
                  </p>
                </CardContent>
              </Card>
            ) : (
              <div className="space-y-4">
                {portal.placements.length > 1 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-medium text-[#64748B]">
                      Your Placements:
                    </span>
                    {portal.placements.map((p) => (
                      <button
                        key={p.assetId}
                        type="button"
                        onClick={() => setSelectedAssetId(p.assetId)}
                        className={cn(
                          'px-3 py-1.5 rounded-md border text-xs font-medium transition-colors cursor-pointer inline-flex items-center gap-2',
                          activePlacement?.assetId === p.assetId
                            ? 'bg-white border-[#0F172A] text-[#0F172A] shadow-xs'
                            : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#475569] hover:bg-white',
                        )}
                      >
                        <span className="font-mono text-[11px]">
                          {p.assetCode}
                        </span>
                        <span>{p.title}</span>
                        <StatusBadge status={p.status} size="xs" />
                      </button>
                    ))}
                  </div>
                )}

                {activePlacement && (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                    {/* Left: Remediation Editor */}
                    <form
                      onSubmit={handleSubmitUpdatedCopy}
                      className="lg:col-span-7 space-y-4"
                    >
                      <Card>
                        <CardHeader className="py-3">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <Badge tone="slate" size="xs" mono>
                                {activePlacement.assetCode} · v
                                {activePlacement.currentVersionNumber}
                              </Badge>
                              <ProductBadge product={activePlacement.product} />
                              <StatusBadge
                                status={activePlacement.status}
                                size="xs"
                              />
                            </div>
                            <CardTitle>{activePlacement.title}</CardTitle>
                            {activePlacement.monitoredUrl && (
                              <div className="font-mono text-[11px] text-[#64748B]">
                                Monitored URL: {activePlacement.monitoredUrl}
                                {activePlacement.lastScannedAt &&
                                  ` · Scanned ${formatRelativeTime(activePlacement.lastScannedAt)}`}
                              </div>
                            )}
                          </div>
                        </CardHeader>

                        <CardContent className="space-y-4">
                          {/* Open Drift Callouts */}
                          {activePlacement.openDrifts.map((drift) => (
                            <div
                              key={drift.id}
                              className="p-3 rounded-md bg-[#FEF2F2] border border-[#FECACA] space-y-2"
                            >
                              <div className="flex items-center gap-2">
                                <AlertOctagon className="h-4 w-4 text-[#DC2626] shrink-0" />
                                <span className="text-xs font-semibold text-[#991B1B]">
                                  {DRIFT_TYPE_LABELS[drift.driftType]} Detected
                                </span>
                              </div>
                              <p className="text-xs text-[#7F1D1D] leading-relaxed">
                                {drift.summary}
                              </p>
                              {drift.cloakingPayload && (
                                <pre className="p-2 rounded bg-[#0F172A] text-[#E2E8F0] font-mono text-[10.5px] whitespace-pre-wrap break-all">
                                  <code>{drift.cloakingPayload}</code>
                                </pre>
                              )}
                            </div>
                          ))}

                          {/* Required Disclosures quick-insert */}
                          {activePlacement.requiredDisclosures.length > 0 && (
                            <div className="p-3 rounded-md bg-[#F8FAFC] border border-[#E2E8F0] space-y-2">
                              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0F172A]">
                                <BookOpen className="h-3.5 w-3.5 text-[#2563EB]" />
                                Approved ClearPath Disclosures (1-Click Insert)
                              </div>
                              <div className="space-y-1.5">
                                {activePlacement.requiredDisclosures.map(
                                  (disc) => (
                                    <div
                                      key={disc.id}
                                      className="p-2 rounded bg-white border border-[#E2E8F0] flex items-start justify-between gap-2"
                                    >
                                      <div className="min-w-0">
                                        <div className="text-[11px] font-semibold text-[#0F172A]">
                                          {disc.title}{' '}
                                          <span className="font-mono text-[#64748B]">
                                            ({disc.id})
                                          </span>
                                        </div>
                                        <div className="text-[11px] text-[#475569] mt-0.5 leading-snug">
                                          {disc.body}
                                        </div>
                                      </div>
                                      <Button
                                        variant="secondary"
                                        size="xs"
                                        onClick={() =>
                                          handleApplyFix(null, disc.body)
                                        }
                                        className="shrink-0"
                                      >
                                        + Insert
                                      </Button>
                                    </div>
                                  ),
                                )}
                              </div>
                            </div>
                          )}

                          {/* Live Copy Editor */}
                          <div>
                            <FieldLabel htmlFor="partner-copy-editor" required>
                              Updated Placement Copy (Plain Text or Clean HTML)
                            </FieldLabel>
                            <Textarea
                              id="partner-copy-editor"
                              value={draftCopy}
                              onChange={(e) => setDraftCopy(e.target.value)}
                              rows={10}
                              className="min-h-[220px] text-[13px] leading-relaxed"
                              placeholder="Update your copy here until live Pre-Flight shows 0 Critical/High violations..."
                            />
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <FieldLabel htmlFor="partner-email">
                                Your Work Email (Optional)
                              </FieldLabel>
                              <Input
                                id="partner-email"
                                type="email"
                                value={submitterEmail}
                                onChange={(e) =>
                                  setSubmitterEmail(e.target.value)
                                }
                                placeholder={`editorial@${portal.partner.domain}`}
                              />
                            </div>
                            <div>
                              <FieldLabel htmlFor="partner-note">
                                Remediation Summary Note
                              </FieldLabel>
                              <Input
                                id="partner-note"
                                value={submitNote}
                                onChange={(e) => setSubmitNote(e.target.value)}
                                placeholder="e.g., Updated APR to 7.49% and moved FTC disclosure above fold"
                              />
                            </div>
                          </div>

                          <div className="pt-2 border-t border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
                            <span className="text-xs text-[#64748B]">
                              Creates a new immutable version directly linked to{' '}
                              <span className="font-mono text-[#0F172A]">
                                {activePlacement.assetCode}
                              </span>
                              .
                            </span>
                            <Button
                              type="submit"
                              variant="primary"
                              size="md"
                              loading={submitting}
                              disabled={!draftCopy.trim()}
                            >
                              <Send className="h-3.5 w-3.5" />
                              Submit Updated Copy to ClearPath
                            </Button>
                          </div>
                        </CardContent>
                      </Card>
                    </form>

                    {/* Right: Live Partner Pre-Flight Feedback */}
                    <div className="lg:col-span-5 lg:sticky lg:top-6 space-y-3">
                      <Card>
                        <CardHeader className="py-3">
                          <div>
                            <CardTitle>Live Compliance Check</CardTitle>
                            <p className="text-[11px] text-[#64748B] mt-0.5">
                              {analyzing
                                ? 'Validating copy against ClearPath rules...'
                                : 'Instant <50ms feedback before you submit'}
                            </p>
                          </div>
                          {liveAnalysis && (
                            <span
                              className={cn(
                                'font-mono text-sm font-bold tabular-nums px-2 py-0.5 rounded border',
                                liveAnalysis.riskScore >= 60
                                  ? 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]'
                                  : liveAnalysis.riskScore >= 20
                                    ? 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]'
                                    : 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]',
                              )}
                            >
                              Risk {liveAnalysis.riskScore}/100
                            </span>
                          )}
                        </CardHeader>

                        <CardContent className="space-y-3">
                          {displayedFindings.length === 0 ? (
                            analyzing || !hasFreshLiveAnalysis ? (
                              <div className="p-5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-center space-y-1.5">
                                <div className="text-xs font-semibold text-[#0F172A]">
                                  Checking copy against ClearPath rules...
                                </div>
                                <p className="text-[11.5px] text-[#64748B]">
                                  Running live &lt;50ms deterministic policy and
                                  rate-card verification.
                                </p>
                              </div>
                            ) : (
                              <div className="p-5 rounded-lg border border-[#A7F3D0] bg-[#ECFDF5]/60 text-center space-y-1.5">
                                <CheckCircle2 className="h-5 w-5 text-[#059669] mx-auto" />
                                <div className="text-xs font-semibold text-[#065F46]">
                                  Ready to submit! Zero violations detected.
                                </div>
                                <p className="text-[11.5px] text-[#047857]">
                                  Your updated placement matches ClearPath&apos;s
                                  active Rate Card and statutory disclosures.
                                </p>
                              </div>
                            )
                          ) : (
                            <div className="space-y-2.5 max-h-[540px] overflow-y-auto">
                              {displayedFindings.map((finding, idx) => (
                                <div
                                  key={`${finding.ruleId}-${idx}`}
                                  className="p-3 rounded-lg border border-[#E2E8F0] bg-white space-y-2"
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <SeverityBadge
                                        severity={finding.severity}
                                        size="xs"
                                      />
                                      <Badge tone="slate" size="xs" mono>
                                        {finding.ruleId}
                                      </Badge>
                                    </div>
                                    {finding.suggestedRewrite && (
                                      <Button
                                        variant="secondary"
                                        size="xs"
                                        onClick={() =>
                                          handleApplyFix(
                                            finding.exactQuote,
                                            finding.suggestedRewrite,
                                          )
                                        }
                                        className="h-6 px-2 text-[11px]"
                                      >
                                        <Wand2 className="h-3 w-3 text-[#2563EB]" />
                                        Apply Fix
                                      </Button>
                                    )}
                                  </div>
                                  <div className="text-xs font-semibold text-[#0F172A]">
                                    {finding.title}
                                  </div>
                                  <div className="font-mono text-[10.5px] text-[#64748B]">
                                    {finding.statutoryCitation}
                                  </div>
                                  <p className="text-xs text-[#334155] leading-relaxed">
                                    {finding.explanation}
                                  </p>
                                  {finding.suggestedRewrite && (
                                    <div className="p-2 rounded bg-[#ECFDF5]/70 border border-[#A7F3D0] text-[11px] text-[#065F46]">
                                      <span className="font-semibold">
                                        Required wording:{' '}
                                      </span>
                                      {finding.suggestedRewrite}
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </CardContent>
                      </Card>
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
