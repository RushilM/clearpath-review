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
import { Badge, Button, SeverityBadge, StatusBadge } from '@/components/ui';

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
    <div className="min-h-screen bg-[#F1F5F9] print:bg-white text-[#0F172A]">
      {/* Non-Printable Utility Toolbar */}
      <div className="no-print sticky top-0 z-30 bg-white border-b border-[#E2E8F0] px-4 lg:px-8 py-2.5">
        <div className="max-w-[920px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/analytics?tab=audit"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#334155] hover:text-[#0F172A]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Audit Log
            </Link>
            {assetIdFilter && (
              <Badge tone="blue" size="xs" mono>
                Scoped Asset: {assetIdFilter}
              </Badge>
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
          <div className="bg-white border border-[#E2E8F0] rounded-lg p-10 text-center text-xs text-[#64748B]">
            Compiling cryptographic Regulatory Examination Certificate...
          </div>
        ) : error || !packet ? (
          <div className="bg-white border border-[#FECACA] rounded-lg p-8 text-center space-y-2">
            <AlertTriangle className="h-6 w-6 text-[#DC2626] mx-auto" />
            <div className="text-sm font-semibold text-[#0F172A]">
              Unable to render Examiner Certificate
            </div>
            <p className="text-xs text-[#64748B]">
              {error || 'No audit packet data returned.'}
            </p>
          </div>
        ) : (
          <article className="bg-white border border-[#CBD5E1] print:border-0 rounded-lg print:rounded-none shadow-sm print:shadow-none p-7 sm:p-10 print:p-0 space-y-7">
            {/* Official Certificate Letterhead */}
            <header className="border-b-2 border-[#0F172A] pb-5 flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="text-[11px] font-mono uppercase tracking-widest text-[#475569]">
                  Regulatory Marketing Compliance Examination Record
                </div>
                <h1 className="text-xl font-bold tracking-tight text-[#0F172A]">
                  {packet.entity.legalName}
                </h1>
                <div className="text-xs text-[#334155] flex flex-wrap items-center gap-2">
                  <span className="font-mono font-semibold">
                    NMLS #{packet.entity.nmlsId}
                  </span>
                  <span>·</span>
                  <span>{CLEARPATH_ENTITY.nmlsUrl}</span>
                  <span>·</span>
                  <span>Packet Schema v{packet.packetVersion}</span>
                </div>
              </div>

              <div className="text-right font-mono text-[11px] text-[#334155] space-y-0.5 tabular-nums">
                <div>
                  <span className="text-[#64748B]">Generated: </span>
                  {new Date(packet.generatedAt).toLocaleString('en-US', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </div>
                <div>
                  <span className="text-[#64748B]">Workspace: </span>
                  {shortHash(packet.workspaceId, 12)}
                </div>
                <div>
                  <span className="text-[#64748B]">Scope: </span>
                  {assetIdFilter
                    ? `Single Asset (${assetIdFilter})`
                    : `Full Workspace (${packet.assets.length} assets)`}
                </div>
              </div>
            </header>

            {/* Section 1: Cryptographic Chain of Custody & Retention Schedule */}
            <section className="space-y-2.5 print-avoid-break">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#0F172A] border-b border-[#E2E8F0] pb-1">
                1. Cryptographic Audit Chain &amp; Statutory Retention Schedule
              </h2>

              <div
                className={
                  packet.chainVerification.valid
                    ? 'p-3.5 rounded-md border border-[#A7F3D0] bg-[#ECFDF5] flex flex-wrap items-center justify-between gap-3'
                    : 'p-3.5 rounded-md border border-[#FECACA] bg-[#FEF2F2] flex flex-wrap items-center justify-between gap-3'
                }
              >
                <div className="flex items-start gap-2.5">
                  {packet.chainVerification.valid ? (
                    <ShieldCheck className="h-5 w-5 text-[#059669] shrink-0 mt-0.5" />
                  ) : (
                    <AlertOctagon className="h-5 w-5 text-[#DC2626] shrink-0 mt-0.5" />
                  )}
                  <div>
                    <div
                      className={
                        packet.chainVerification.valid
                          ? 'text-xs font-bold text-[#065F46]'
                          : 'text-xs font-bold text-[#991B1B]'
                      }
                    >
                      {packet.chainVerification.valid
                        ? `SHA-256 HASH CHAIN VERIFIED — ${packet.chainVerification.totalEvents} APPEND-ONLY EVENTS · 0 TAMPERING`
                        : `INTEGRITY FAILURE AT SEQUENCE #${packet.chainVerification.brokenSeqNo}`}
                    </div>
                    <div className="text-[11px] text-[#334155] mt-0.5">
                      Verified at{' '}
                      <span className="font-mono">
                        {packet.chainVerification.verifiedAt}
                      </span>
                      {packet.chainVerification.latestEventHash && (
                        <>
                          {' · '}Chain Head:{' '}
                          <span className="font-mono font-semibold">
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
                <Badge tone="slate" size="xs" mono>
                  {packet.entity.retentionMonths}-MONTH UNIFIED FLOOR
                </Badge>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[11px]">
                <div className="p-2.5 rounded border border-[#E2E8F0] bg-[#F8FAFC]">
                  <div className="font-mono font-semibold text-[#0F172A]">
                    12 CFR § 1014.5 (Reg N / MAP)
                  </div>
                  <div className="text-[#475569] mt-0.5">
                    24-month retention for mortgage commercial communications &amp;
                    scripts.
                  </div>
                </div>
                <div className="p-2.5 rounded border border-[#E2E8F0] bg-[#F8FAFC]">
                  <div className="font-mono font-semibold text-[#0F172A]">
                    12 CFR § 1026.25 (Reg Z / TILA)
                  </div>
                  <div className="text-[#475569] mt-0.5">
                    2-year evidence of compliance for open-end &amp; closed-end
                    credit ads.
                  </div>
                </div>
                <div className="p-2.5 rounded border border-[#E2E8F0] bg-[#F8FAFC]">
                  <div className="font-mono font-semibold text-[#0F172A]">
                    12 CFR § 1002.12 (Reg B / ECOA)
                  </div>
                  <div className="text-[#475569] mt-0.5">
                    25-month retention floor for prescreened credit solicitation
                    records.
                  </div>
                </div>
              </div>
            </section>

            {/* Section 2: Active Rate Card Snapshot */}
            <section className="space-y-2.5 print-avoid-break">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#0F172A] border-b border-[#E2E8F0] pb-1">
                2. Authoritative Rate Card Snapshot at Examination Time
              </h2>
              <table className="w-full text-left border-collapse text-[11.5px] border border-[#E2E8F0]">
                <thead>
                  <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[10.5px] font-semibold uppercase text-[#475569]">
                    <th className="py-2 px-2.5">Rate Card</th>
                    <th className="py-2 px-2.5">Published APR / Rate</th>
                    <th className="py-2 px-2.5">Fees</th>
                    <th className="py-2 px-2.5">Representative Example</th>
                    <th className="py-2 px-2.5 text-right">Effective</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {packet.rateCards.map((rc) => (
                    <tr key={rc.id}>
                      <td className="py-2 px-2.5">
                        <div className="font-semibold text-[#0F172A]">
                          {rc.productName}
                        </div>
                        <div className="font-mono text-[10px] text-[#64748B]">
                          {rc.id} · v{rc.version}
                        </div>
                      </td>
                      <td className="py-2 px-2.5 font-mono tabular-nums">
                        {rc.introApr !== null && rc.introMonths
                          ? `${formatApr(rc.introApr, 0)} Intro (${rc.introMonths}m); ${formatAprRange(rc.minApr, rc.maxApr)} var`
                          : rc.baseRate !== null
                            ? `${formatApr(rc.baseRate)} rate / ${formatApr(rc.minApr)} APR`
                            : formatAprRange(rc.minApr, rc.maxApr)}
                      </td>
                      <td className="py-2 px-2.5 font-mono tabular-nums">
                        {rc.annualFee !== null
                          ? `${formatCurrency(rc.annualFee)}/yr`
                          : rc.originationFeeMinPct !== null
                            ? `${rc.originationFeeMinPct}%–${rc.originationFeeMaxPct}% orig`
                            : '—'}
                      </td>
                      <td className="py-2 px-2.5 text-[11px] text-[#334155]">
                        {rc.repExampleText}
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono text-[10.5px] whitespace-nowrap">
                        {formatDateShort(rc.effectiveAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            {/* Section 3: Audited Assets, Version Snapshots & Override Rationales */}
            <section className="space-y-3">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#0F172A] border-b border-[#E2E8F0] pb-1">
                3. Asset Version Snapshots, Findings &amp; Override Rationales (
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
                      className="border border-[#CBD5E1] rounded-md p-3.5 space-y-2.5 print-avoid-break"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#E2E8F0] pb-2">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono text-xs font-bold text-[#0F172A]">
                              {entry.asset.assetCode}
                            </span>
                            <span className="text-xs font-semibold text-[#0F172A]">
                              {entry.asset.title}
                            </span>
                          </div>
                          <div className="text-[11px] text-[#475569] mt-0.5">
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
                          <StatusBadge status={entry.asset.status} size="xs" />
                          <div className="font-mono text-[10px] text-[#64748B]">
                            {entry.asset.approvedAt
                              ? `Approved ${formatDateShort(entry.asset.approvedAt)} by ${entry.asset.approvedBy ?? 'Compliance'}`
                              : `Status: ${ASSET_STATUS_LABELS[entry.asset.status]}`}
                          </div>
                        </div>
                      </div>

                      {/* Immutable Version Snapshots */}
                      <div className="space-y-1">
                        <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#64748B]">
                          Immutable Version Chain ({entry.versions.length})
                        </div>
                        <div className="space-y-1">
                          {entry.versions.map((ver) => (
                            <div
                              key={ver.id}
                              className="px-2.5 py-1.5 rounded bg-[#F8FAFC] border border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2 text-[11px]"
                            >
                              <div className="flex items-center gap-2">
                                <span className="font-mono font-semibold text-[#0F172A]">
                                  v{ver.versionNumber}
                                </span>
                                <span className="font-mono text-[10.5px] text-[#475569]">
                                  sha256:{shortHash(ver.contentSha256, 16)}
                                </span>
                                <span className="text-[#64748B]">
                                  ({ENGINE_MODE_LABELS[ver.engineMode]})
                                </span>
                              </div>
                              <span className="font-mono text-[10.5px] text-[#64748B] tabular-nums">
                                Risk {ver.riskScore}/100 ·{' '}
                                {formatDateShort(ver.createdAt)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Override Rationales & Open Findings */}
                      {dismissedFindings.length > 0 && (
                        <div className="space-y-1">
                          <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#B45309]">
                            Logged Legal / Compliance Overrides (
                            {dismissedFindings.length})
                          </div>
                          {dismissedFindings.map((f) => (
                            <div
                              key={f.id}
                              className="p-2 rounded bg-[#FFFBEB] border border-[#FDE68A] text-[11px] space-y-0.5"
                            >
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <SeverityBadge severity={f.severity} size="xs" />
                                <span className="font-mono font-semibold text-[#0F172A]">
                                  {f.ruleId}
                                </span>
                                <span className="font-medium text-[#92400E]">
                                  {f.dismissRationaleCode
                                    ? DISMISS_RATIONALE_LABELS[
                                        f.dismissRationaleCode
                                      ]
                                    : 'Dismissed'}
                                </span>
                              </div>
                              <div className="text-[#78350F]">
                                Rationale: {f.dismissRationaleNote || '—'} (by{' '}
                                {f.dismissedBy ?? 'Reviewer'},{' '}
                                {formatDateShort(f.dismissedAt)})
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {openFindings.length > 0 && (
                        <div className="text-[11px] text-[#475569]">
                          <span className="font-semibold text-[#B91C1C]">
                            Open Findings ({openFindings.length}):{' '}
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
            <section className="space-y-2.5 print-break-before">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#0F172A] border-b border-[#E2E8F0] pb-1">
                4. Append-Only Hash-Chained Audit Trail (
                {packet.auditEvents.length} Events)
              </h2>
              <table className="w-full text-left border-collapse text-[10.5px] border border-[#E2E8F0]">
                <thead>
                  <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[10px] font-semibold uppercase text-[#475569]">
                    <th className="py-1.5 px-2">Seq</th>
                    <th className="py-1.5 px-2">Timestamp</th>
                    <th className="py-1.5 px-2">Event</th>
                    <th className="py-1.5 px-2">Actor</th>
                    <th className="py-1.5 px-2">Summary</th>
                    <th className="py-1.5 px-2">prev → event_hash</th>
                    <th className="py-1.5 px-2 text-right">Retain Until</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {packet.auditEvents.map((ev) => (
                    <tr key={ev.id}>
                      <td className="py-1.5 px-2 font-mono tabular-nums">
                        #{ev.seqNo}
                      </td>
                      <td className="py-1.5 px-2 font-mono whitespace-nowrap tabular-nums">
                        {formatDateShort(ev.createdAt)}
                      </td>
                      <td className="py-1.5 px-2 font-medium">
                        {AUDIT_EVENT_TYPE_LABELS[
                          ev.eventType as AuditEventType
                        ] ?? ev.eventType}
                      </td>
                      <td className="py-1.5 px-2 whitespace-nowrap">
                        {ev.actorName}
                      </td>
                      <td className="py-1.5 px-2 text-[#334155]">
                        {ev.summary}
                      </td>
                      <td className="py-1.5 px-2 font-mono whitespace-nowrap tabular-nums">
                        {shortHash(ev.prevHash, 6)}→{shortHash(ev.eventHash, 6)}
                      </td>
                      <td className="py-1.5 px-2 font-mono text-right whitespace-nowrap tabular-nums">
                        {formatDateShort(ev.retainUntil)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            {/* Attestation Footer */}
            <footer className="pt-4 border-t border-[#CBD5E1] flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-[#64748B] print-avoid-break">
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
        <div className="min-h-screen bg-white p-10 text-center text-xs text-[#64748B]">
          Loading Regulatory Examiner Certificate...
        </div>
      }
    >
      <AuditCertificateInner />
    </React.Suspense>
  );
}
