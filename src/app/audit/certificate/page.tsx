'use client';

import * as React from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowLeft,
  Download,
  Printer,
  ShieldCheck,
} from 'lucide-react';
import {
  ASSET_STATUS_LABELS,
  AUDIT_EVENT_TYPE_LABELS,
  CHANNEL_LABELS,
  CLEARPATH_ENTITY,
  DISMISS_RATIONALE_LABELS,
  ENGINE_MODE_LABELS,
  PRODUCT_LABELS,
  RISK_TIER_LABELS,
  SEVERITY_LABELS,
  type AuditEventType,
} from '@/lib/domain/enums';
import type { AuditPacketDTO } from '@/lib/domain/types';
import {
  formatApr,
  formatAprRange,
  formatCurrency,
  formatDateShort,
  shortHash,
} from '@/lib/utils';
import {
  Button,
  StatusDot,
  getAssetStatusDotTone,
  getSeverityDotTone,
} from '@/components/ui';

function AuditCertificateInner() {
  const searchParams = useSearchParams();
  const assetIdFilter = searchParams.get('assetId');

  const [packet, setPacket] = React.useState<AuditPacketDTO | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    const controller = new AbortController();
    async function loadPacket() {
      setLoading(true);
      setError(null);
      try {
        const query = assetIdFilter
          ? `?assetId=${encodeURIComponent(assetIdFilter)}`
          : '';
        const res = await fetch(`/api/audit/export${query}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          throw new Error(
            body.error ||
              `Failed to generate examiner packet (HTTP ${res.status})`,
          );
        }
        const data = (await res.json()) as AuditPacketDTO;
        setPacket(data);
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to load examiner certificate.',
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }
    void loadPacket();
    return () => controller.abort();
  }, [assetIdFilter]);

  const handleDownloadJson = () => {
    if (!packet) return;
    const blob = new Blob([JSON.stringify(packet, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const stamp = new Date().toISOString().slice(0, 10);
    const suffix = assetIdFilter ? `-${assetIdFilter}` : '';
    a.href = url;
    a.download = `clearpath-examiner-certificate${suffix}-${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-canvas print:bg-surface text-ink">
      {/* Non-Printable Utility Toolbar */}
      <div className="no-print sticky top-0 z-30 bg-surface border-b border-line px-4 lg:px-8 h-12 flex items-center">
        <div className="w-full max-w-[920px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/analytics?tab=audit"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary hover:text-ink transition-colors duration-100"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Audit Trail
            </Link>
            {assetIdFilter && (
              <span className="text-xs text-ink-tertiary tabular-nums">
                · Scoped to {assetIdFilter}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={!packet}
              onClick={handleDownloadJson}
            >
              <Download className="h-3.5 w-3.5" />
              Download JSON
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!packet}
              onClick={() => window.print()}
            >
              <Printer className="h-3.5 w-3.5" />
              Print / Save PDF
            </Button>
          </div>
        </div>
      </div>

      {/* Formal Printable Examiner Document */}
      <main className="max-w-[920px] mx-auto my-6 print:my-0 px-4 print:px-0">
        {loading ? (
          <div className="bg-surface border border-line rounded-lg p-10 text-center text-xs text-ink-tertiary">
            Compiling cryptographic Regulatory Examination Certificate...
          </div>
        ) : error || !packet ? (
          <div className="bg-surface border border-danger-border rounded-lg p-8 text-center space-y-2">
            <AlertTriangle className="h-6 w-6 text-danger mx-auto" />
            <div className="text-sm font-semibold text-ink">
              Unable to render Examiner Certificate
            </div>
            <p className="text-xs text-ink-tertiary">
              {error || 'No audit packet data returned.'}
            </p>
          </div>
        ) : (
          <article className="bg-surface border border-line print:border-0 rounded-lg print:rounded-none p-7 sm:p-10 print:p-0 space-y-7">
            {/* Official Certificate Letterhead */}
            <header className="border-b border-ink pb-5 flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="text-xs font-medium text-ink-tertiary">
                  Regulatory Marketing Compliance Examination Record
                </div>
                <h1 className="text-xl font-semibold tracking-tight text-ink">
                  {packet.entity.legalName}
                </h1>
                <div className="text-xs text-ink-secondary flex flex-wrap items-center gap-2 tabular-nums">
                  <span className="font-medium text-ink">
                    NMLS #{packet.entity.nmlsId}
                  </span>
                  <span>·</span>
                  <span>{CLEARPATH_ENTITY.nmlsUrl}</span>
                  <span>·</span>
                  <span>Packet Schema v{packet.packetVersion}</span>
                </div>
              </div>

              <div className="text-right text-[11.5px] text-ink-secondary space-y-0.5 tabular-nums">
                <div>
                  <span className="text-ink-tertiary">Generated: </span>
                  {new Date(packet.generatedAt).toLocaleString('en-US', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </div>
                <div>
                  <span className="text-ink-tertiary">Workspace: </span>
                  <span className="font-mono">
                    {shortHash(packet.workspaceId, 12)}
                  </span>
                </div>
                <div>
                  <span className="text-ink-tertiary">Scope: </span>
                  {assetIdFilter
                    ? `Single Asset (${assetIdFilter})`
                    : `Full Workspace (${packet.assets.length} assets)`}
                </div>
              </div>
            </header>

            {/* Section 1: Cryptographic Chain of Custody & Retention Schedule */}
            <section className="space-y-3 print-avoid-break">
              <h2 className="text-[13px] font-semibold text-ink border-b border-line pb-1.5">
                1. Cryptographic audit chain &amp; statutory retention schedule
              </h2>

              <div
                className={
                  packet.chainVerification.valid
                    ? 'p-3.5 rounded-lg border border-success-border bg-success-bg flex flex-wrap items-center justify-between gap-3'
                    : 'p-3.5 rounded-lg border border-danger-border bg-danger-bg flex flex-wrap items-center justify-between gap-3'
                }
              >
                <div className="flex items-start gap-2.5">
                  {packet.chainVerification.valid ? (
                    <ShieldCheck className="h-4 w-4 text-success shrink-0 mt-0.5" />
                  ) : (
                    <AlertOctagon className="h-4 w-4 text-danger shrink-0 mt-0.5" />
                  )}
                  <div>
                    <div
                      className={
                        packet.chainVerification.valid
                          ? 'text-xs font-semibold text-success-text tabular-nums'
                          : 'text-xs font-semibold text-danger-text tabular-nums'
                      }
                    >
                      {packet.chainVerification.valid
                        ? `SHA-256 hash chain verified — ${packet.chainVerification.totalEvents} append-only events · 0 tampering`
                        : `Integrity failure at sequence #${packet.chainVerification.brokenSeqNo}`}
                    </div>
                    <div className="text-[11.5px] text-ink-secondary mt-0.5 tabular-nums">
                      Verified at{' '}
                      <span className="font-mono">
                        {packet.chainVerification.verifiedAt}
                      </span>
                      {packet.chainVerification.latestEventHash && (
                        <>
                          {' · '}Chain head:{' '}
                          <span className="font-mono font-medium text-ink">
                            {shortHash(
                              packet.chainVerification.latestEventHash,
                              16,
                            )}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
                <span className="text-[11.5px] font-medium text-ink-secondary tabular-nums">
                  {packet.entity.retentionMonths}-month unified floor
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[11.5px]">
                <div className="p-3 rounded-lg border border-line bg-canvas">
                  <div className="font-medium text-ink">
                    12 CFR § 1014.5 (Reg N / MAP)
                  </div>
                  <div className="text-ink-secondary mt-0.5 leading-relaxed">
                    24-month retention for mortgage commercial communications
                    &amp; scripts.
                  </div>
                </div>
                <div className="p-3 rounded-lg border border-line bg-canvas">
                  <div className="font-medium text-ink">
                    12 CFR § 1026.25 (Reg Z / TILA)
                  </div>
                  <div className="text-ink-secondary mt-0.5 leading-relaxed">
                    2-year evidence of compliance for open-end &amp; closed-end
                    credit ads.
                  </div>
                </div>
                <div className="p-3 rounded-lg border border-line bg-canvas">
                  <div className="font-medium text-ink">
                    12 CFR § 1002.12 (Reg B / ECOA)
                  </div>
                  <div className="text-ink-secondary mt-0.5 leading-relaxed">
                    25-month retention floor for prescreened credit solicitation
                    records.
                  </div>
                </div>
              </div>
            </section>

            {/* Section 2: Active Rate Card Snapshot */}
            <section className="space-y-3 print-avoid-break">
              <h2 className="text-[13px] font-semibold text-ink border-b border-line pb-1.5">
                2. Authoritative rate card snapshot at examination time
              </h2>
              <div className="border border-line rounded-lg overflow-hidden">
                <table className="w-full text-left border-collapse text-[12px]">
                  <thead>
                    <tr className="bg-canvas border-b border-line text-[11.5px] font-medium text-ink-tertiary">
                      <th className="py-2 px-3">Rate card</th>
                      <th className="py-2 px-3">Published APR / rate</th>
                      <th className="py-2 px-3">Fees</th>
                      <th className="py-2 px-3">Representative example</th>
                      <th className="py-2 px-3 text-right">Effective</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-subtle">
                    {packet.rateCards.map((rc) => (
                      <tr key={rc.id}>
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-ink">
                            {rc.productName}
                          </div>
                          <div className="text-[11px] text-ink-tertiary tabular-nums">
                            {rc.id} · v{rc.version}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 tabular-nums text-ink">
                          {rc.introApr !== null && rc.introMonths
                            ? `${formatApr(rc.introApr, 0)} Intro (${rc.introMonths}m); ${formatAprRange(rc.minApr, rc.maxApr)} var`
                            : rc.baseRate !== null
                              ? `${formatApr(rc.baseRate)} rate / ${formatApr(rc.minApr)} APR`
                              : formatAprRange(rc.minApr, rc.maxApr)}
                        </td>
                        <td className="py-2.5 px-3 tabular-nums text-ink-secondary">
                          {rc.annualFee !== null
                            ? `${formatCurrency(rc.annualFee)}/yr`
                            : rc.originationFeeMinPct !== null
                              ? `${rc.originationFeeMinPct}%–${rc.originationFeeMaxPct}% orig`
                              : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-[11.5px] text-ink-secondary">
                          {rc.repExampleText}
                        </td>
                        <td className="py-2.5 px-3 text-right text-[11.5px] text-ink-secondary tabular-nums whitespace-nowrap">
                          {formatDateShort(rc.effectiveAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Section 3: Audited Assets, Version Snapshots & Override Rationales */}
            <section className="space-y-3">
              <h2 className="text-[13px] font-semibold text-ink border-b border-line pb-1.5 tabular-nums">
                3. Asset version snapshots, findings &amp; override rationales (
                {packet.assets.length})
              </h2>

              <div className="space-y-3.5">
                {packet.assets.map((entry) => {
                  const dismissedFindings = entry.findings.filter(
                    (f) => f.status === 'DISMISSED',
                  );
                  const openFindings = entry.findings.filter(
                    (f) => f.status === 'OPEN',
                  );
                  return (
                    <div
                      key={entry.asset.id}
                      className="border border-line rounded-lg p-4 space-y-3 print-avoid-break"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-line-subtle pb-2.5">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-medium text-ink-tertiary tabular-nums">
                              {entry.asset.assetCode}
                            </span>
                            <span className="text-[13px] font-semibold text-ink">
                              {entry.asset.title}
                            </span>
                          </div>
                          <div className="text-[11.5px] text-ink-secondary mt-0.5 tabular-nums">
                            {PRODUCT_LABELS[entry.asset.product]} ·{' '}
                            {CHANNEL_LABELS[entry.asset.channel]}
                            {entry.asset.affiliatePartnerName
                              ? ` · Partner: ${entry.asset.affiliatePartnerName}`
                              : ' · Internal Owned'}
                            {' · '}
                            {RISK_TIER_LABELS[entry.asset.riskTier]} (Risk{' '}
                            {entry.asset.riskScore}/100)
                          </div>
                        </div>
                        <div className="text-right space-y-0.5">
                          <div className="flex justify-end">
                            <StatusDot
                              tone={getAssetStatusDotTone(entry.asset.status)}
                              label={ASSET_STATUS_LABELS[entry.asset.status]}
                              className="text-xs font-medium text-ink"
                            />
                          </div>
                          <div className="text-[11px] text-ink-tertiary tabular-nums">
                            {entry.asset.approvedAt
                              ? `Approved ${formatDateShort(entry.asset.approvedAt)} by ${entry.asset.approvedBy ?? 'Compliance'}`
                              : `Status: ${ASSET_STATUS_LABELS[entry.asset.status]}`}
                          </div>
                        </div>
                      </div>

                      {/* Immutable Version Snapshots */}
                      <div className="space-y-1.5">
                        <div className="text-[11.5px] font-medium text-ink-tertiary tabular-nums">
                          Immutable version chain ({entry.versions.length})
                        </div>
                        <div className="space-y-1">
                          {entry.versions.map((ver) => (
                            <div
                              key={ver.id}
                              className="px-3 py-1.5 rounded-md bg-canvas border border-line-subtle flex flex-wrap items-center justify-between gap-2 text-[11.5px]"
                            >
                              <div className="flex items-center gap-2">
                                <span className="font-medium text-ink tabular-nums">
                                  v{ver.versionNumber}
                                </span>
                                <span className="font-mono text-[11px] text-ink-secondary">
                                  sha256:{shortHash(ver.contentSha256, 16)}
                                </span>
                                <span className="text-ink-tertiary">
                                  ({ENGINE_MODE_LABELS[ver.engineMode]})
                                </span>
                              </div>
                              <span className="text-[11px] text-ink-tertiary tabular-nums">
                                Risk {ver.riskScore}/100 ·{' '}
                                {formatDateShort(ver.createdAt)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Override Rationales & Open Findings */}
                      {dismissedFindings.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="text-[11.5px] font-medium text-warning-text tabular-nums">
                            Logged legal / compliance overrides (
                            {dismissedFindings.length})
                          </div>
                          {dismissedFindings.map((f) => (
                            <div
                              key={f.id}
                              className="p-2.5 rounded-md bg-warning-bg border border-warning-border text-[11.5px] space-y-1"
                            >
                              <div className="flex items-center gap-2 flex-wrap">
                                <StatusDot
                                  tone={getSeverityDotTone(f.severity)}
                                  label={SEVERITY_LABELS[f.severity]}
                                  className="text-xs font-medium text-ink"
                                />
                                <span className="font-mono text-[11px] font-medium text-ink">
                                  {f.ruleId}
                                </span>
                                <span className="text-warning-text font-medium">
                                  {f.dismissRationaleCode
                                    ? DISMISS_RATIONALE_LABELS[
                                        f.dismissRationaleCode
                                      ]
                                    : 'Dismissed'}
                                </span>
                              </div>
                              <div className="text-ink-secondary leading-relaxed">
                                Rationale: {f.dismissRationaleNote || '—'} (by{' '}
                                {f.dismissedBy ?? 'Reviewer'},{' '}
                                {formatDateShort(f.dismissedAt)})
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {openFindings.length > 0 && (
                        <div className="text-[11.5px] text-ink-secondary">
                          <span className="font-medium text-danger-text">
                            Open findings ({openFindings.length}):{' '}
                          </span>
                          {openFindings
                            .map((f) => `${f.ruleId} (${f.severity})`)
                            .join(', ')}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Section 4: Hash-Chained Audit Ledger */}
            <section className="space-y-3 print-break-before">
              <h2 className="text-[13px] font-semibold text-ink border-b border-line pb-1.5 tabular-nums">
                4. Append-only hash-chained audit trail (
                {packet.auditEvents.length} events)
              </h2>
              <div className="border border-line rounded-lg overflow-hidden">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead>
                    <tr className="bg-canvas border-b border-line text-[11px] font-medium text-ink-tertiary">
                      <th className="py-2 px-2.5">Seq</th>
                      <th className="py-2 px-2.5">Timestamp</th>
                      <th className="py-2 px-2.5">Event</th>
                      <th className="py-2 px-2.5">Actor</th>
                      <th className="py-2 px-2.5">Summary</th>
                      <th className="py-2 px-2.5">prev → event_hash</th>
                      <th className="py-2 px-2.5 text-right">Retain until</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-subtle">
                    {packet.auditEvents.map((ev) => (
                      <tr key={ev.id}>
                        <td className="py-1.5 px-2.5 font-mono tabular-nums text-ink-tertiary">
                          #{ev.seqNo}
                        </td>
                        <td className="py-1.5 px-2.5 whitespace-nowrap tabular-nums text-ink-secondary">
                          {formatDateShort(ev.createdAt)}
                        </td>
                        <td className="py-1.5 px-2.5 font-medium text-ink">
                          {AUDIT_EVENT_TYPE_LABELS[
                            ev.eventType as AuditEventType
                          ] ?? ev.eventType}
                        </td>
                        <td className="py-1.5 px-2.5 whitespace-nowrap text-ink-secondary">
                          {ev.actorName}
                        </td>
                        <td className="py-1.5 px-2.5 text-ink-secondary">
                          {ev.summary}
                        </td>
                        <td className="py-1.5 px-2.5 font-mono whitespace-nowrap tabular-nums text-ink-tertiary">
                          {shortHash(ev.prevHash, 6)}→
                          {shortHash(ev.eventHash, 6)}
                        </td>
                        <td className="py-1.5 px-2.5 text-right whitespace-nowrap tabular-nums text-ink-secondary">
                          {formatDateShort(ev.retainUntil)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Attestation Footer */}
            <footer className="pt-4 border-t border-line flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-tertiary print-avoid-break">
              <span>
                Certified System Export · {packet.entity.legalName} (NMLS #
                {packet.entity.nmlsId})
              </span>
              <span className="font-mono">
                {packet.entity.retentionCitation}
              </span>
            </footer>
          </article>
        )}
      </main>
    </div>
  );
}

export default function AuditCertificatePage() {
  return (
    <React.Suspense
      fallback={
        <div className="min-h-screen bg-surface p-10 text-center text-xs text-ink-tertiary">
          Loading Regulatory Examiner Certificate...
        </div>
      }
    >
      <AuditCertificateInner />
    </React.Suspense>
  );
}
