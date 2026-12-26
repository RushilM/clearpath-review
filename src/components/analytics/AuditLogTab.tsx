'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertOctagon,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Download,
  FileCheck2,
  Link2,
  Printer,
  Search,
  ShieldCheck,
} from 'lucide-react';
import {
  ACTOR_ROLE_LABELS,
  ACTOR_ROLE_VALUES,
  AUDIT_EVENT_TYPE_LABELS,
  AUDIT_EVENT_TYPE_VALUES,
  CLEARPATH_ENTITY,
  type ActorRole,
  type AuditEventType,
} from '@/lib/domain/enums';
import type {
  AuditChainVerification,
  AuditEventDTO,
} from '@/lib/domain/types';
import {
  formatDateShort,
  formatRelativeTime,
  shortHash,
} from '@/lib/utils';
import {
  Badge,
  Button,
  Card,
  CardContent,
  Input,
  Select,
  useToast,
} from '@/components/ui';
import { useWorkspace } from '@/components/shell';

interface AuditLogTabProps {
  events: AuditEventDTO[];
  verification: AuditChainVerification | null;
  loading: boolean;
}

export function AuditLogTab({
  events,
  verification,
  loading,
}: AuditLogTabProps) {
  const { toast } = useToast();
  const { actorName, actorRole, markStepDone, bumpWorkspaceRevision } =
    useWorkspace();

  const [search, setSearch] = React.useState('');
  const [eventTypeFilter, setEventTypeFilter] = React.useState<string>('ALL');
  const [roleFilter, setRoleFilter] = React.useState<string>('ALL');
  const [expandedId, setExpandedId] = React.useState<string | null>(null);
  const [exporting, setExporting] = React.useState(false);

  const filteredEvents = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return events.filter((ev) => {
      if (eventTypeFilter !== 'ALL' && ev.eventType !== eventTypeFilter) {
        return false;
      }
      if (roleFilter !== 'ALL' && ev.actorRole !== roleFilter) {
        return false;
      }
      if (!q) return true;
      return (
        ev.summary.toLowerCase().includes(q) ||
        ev.actorName.toLowerCase().includes(q) ||
        ev.entityId.toLowerCase().includes(q) ||
        (ev.assetId ?? '').toLowerCase().includes(q) ||
        ev.eventHash.toLowerCase().includes(q) ||
        ev.prevHash.toLowerCase().includes(q)
      );
    });
  }, [events, search, eventTypeFilter, roleFilter]);

  const handleExportJson = async () => {
    setExporting(true);
    try {
      const query = new URLSearchParams({
        logExport: '1',
        actorName,
        actorRole,
      });
      const res = await fetch(`/api/audit/export?${query.toString()}`, {
        cache: 'no-store',
      });
      if (!res.ok) {
        throw new Error(`Export failed (HTTP ${res.status})`);
      }
      const packet = await res.json();
      const blob = new Blob([JSON.stringify(packet, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const stamp = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `clearpath-examiner-packet-${stamp}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      markStepDone('import-export-audit');
      bumpWorkspaceRevision();
      toast({
        title: 'Examiner Packet exported (JSON)',
        description:
          'Includes SHA-256 chain verification, live rate-card snapshot, asset version hashes, and override rationales.',
        variant: 'success',
      });
    } catch (err) {
      toast({
        title: 'Failed to export Examiner Packet',
        description:
          err instanceof Error ? err.message : 'Unable to reach export route.',
        variant: 'error',
      });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Live Cryptographic Integrity & 25-Month Retention Banner */}
      {verification && (
        <div
          className={
            verification.valid
              ? 'rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] p-4 flex flex-wrap items-center justify-between gap-3'
              : 'rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-4 flex flex-wrap items-center justify-between gap-3'
          }
        >
          <div className="flex items-start gap-3">
            {verification.valid ? (
              <ShieldCheck className="h-5 w-5 text-[#059669] shrink-0 mt-0.5" />
            ) : (
              <AlertOctagon className="h-5 w-5 text-[#DC2626] shrink-0 mt-0.5" />
            )}
            <div className="space-y-1">
              <div
                className={
                  verification.valid
                    ? 'text-[13.5px] font-semibold text-[#065F46] flex items-center gap-2 flex-wrap'
                    : 'text-[13.5px] font-semibold text-[#991B1B] flex items-center gap-2 flex-wrap'
                }
              >
                {verification.valid ? (
                  <span>
                    SHA-256 Hash Chain Verified ({verification.totalEvents}{' '}
                    events · 0 tampering)
                  </span>
                ) : (
                  <span>
                    Hash Chain Integrity Break Detected at Seq #
                    {verification.brokenSeqNo}
                  </span>
                )}
                {verification.latestEventHash && (
                  <Badge tone="emerald" size="xs" mono>
                    head:{shortHash(verification.latestEventHash, 12)}
                  </Badge>
                )}
              </div>
              <div
                className={
                  verification.valid
                    ? 'text-xs text-[#047857]'
                    : 'text-xs text-[#7F1D1D]'
                }
              >
                Unified 25-Month Examiner Retention Floor:{' '}
                <span className="font-mono text-[11px]">
                  {CLEARPATH_ENTITY.retentionCitation}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              variant="outline"
              size="sm"
              loading={exporting}
              onClick={handleExportJson}
              className="bg-white"
            >
              <Download className="h-3.5 w-3.5" />
              Export Examiner Packet (JSON)
            </Button>
            <Link
              href="/audit/certificate"
              onClick={() => markStepDone('import-export-audit')}
              className="h-8 px-3 rounded-md bg-[#0F172A] text-white hover:bg-[#1E293B] inline-flex items-center gap-1.5 text-xs font-medium transition-colors"
            >
              <Printer className="h-3.5 w-3.5" />
              Print Examiner Certificate
            </Link>
          </div>
        </div>
      )}

      {/* Filter Bar + Immutable Event Ledger */}
      <Card>
        <div className="px-4 py-3 bg-[#F8FAFC] border-b border-[#E2E8F0] flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="h-3.5 w-3.5 text-[#94A3B8] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter by summary, actor, asset ID, or SHA-256 prefix..."
              className="pl-8 h-8 text-xs"
            />
          </div>

          <div className="w-52">
            <Select
              aria-label="Filter by audit event type"
              value={eventTypeFilter}
              onChange={(e) => setEventTypeFilter(e.target.value)}
              className="h-8 text-xs"
            >
              <option value="ALL">All Event Types</option>
              {AUDIT_EVENT_TYPE_VALUES.map((type) => (
                <option key={type} value={type}>
                  {AUDIT_EVENT_TYPE_LABELS[type]}
                </option>
              ))}
            </Select>
          </div>

          <div className="w-40">
            <Select
              aria-label="Filter by actor role"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="h-8 text-xs"
            >
              <option value="ALL">All Roles</option>
              {ACTOR_ROLE_VALUES.map((role) => (
                <option key={role} value={role}>
                  {ACTOR_ROLE_LABELS[role]}
                </option>
              ))}
            </Select>
          </div>

          <span className="ml-auto font-mono text-[11px] text-[#64748B] tabular-nums">
            {filteredEvents.length} of {events.length} events
          </span>
        </div>

        {loading ? (
          <CardContent className="py-10 text-center text-xs text-[#64748B]">
            Verifying append-only SHA-256 ledger...
          </CardContent>
        ) : filteredEvents.length === 0 ? (
          <CardContent className="py-10 text-center text-xs text-[#64748B]">
            <FileCheck2 className="h-5 w-5 text-[#94A3B8] mx-auto mb-1.5" />
            No audit events match your filters.
          </CardContent>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                  <th className="py-2.5 px-3 w-16">Seq</th>
                  <th className="py-2.5 px-3">Event &amp; Summary</th>
                  <th className="py-2.5 px-3">Actor &amp; Role</th>
                  <th className="py-2.5 px-3">Entity / Asset</th>
                  <th className="py-2.5 px-3">SHA-256 Chain Link</th>
                  <th className="py-2.5 px-3 text-right">Time / Retain</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9] text-xs">
                {filteredEvents.map((ev) => {
                  const isExpanded = expandedId === ev.id;
                  const rationaleCode =
                    typeof ev.payload?.rationaleCode === 'string'
                      ? ev.payload.rationaleCode
                      : null;
                  const rationaleNote =
                    typeof ev.payload?.rationaleNote === 'string'
                      ? ev.payload.rationaleNote
                      : null;

                  return (
                    <React.Fragment key={ev.id}>
                      <tr
                        onClick={() =>
                          setExpandedId(isExpanded ? null : ev.id)
                        }
                        className="hover:bg-[#F8FAFC] cursor-pointer transition-colors"
                      >
                        <td className="py-2.5 px-3 whitespace-nowrap font-mono text-[11px] text-[#64748B] tabular-nums">
                          <span className="inline-flex items-center gap-1">
                            {isExpanded ? (
                              <ChevronDown className="h-3 w-3" />
                            ) : (
                              <ChevronRight className="h-3 w-3" />
                            )}
                            #{ev.seqNo}
                          </span>
                        </td>

                        <td className="py-2.5 px-3 max-w-[380px]">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <Badge
                              tone={
                                ev.eventType.includes('APPROVED')
                                  ? 'emerald'
                                  : ev.eventType.includes('DRIFT') ||
                                      ev.eventType.includes('REJECTED') ||
                                      ev.eventType.includes('CASCADE') ||
                                      ev.eventType.includes('STALE')
                                    ? 'rose'
                                    : ev.eventType.includes('DISMISSED') ||
                                        ev.eventType.includes('ESCALATED') ||
                                        ev.eventType.includes('REMEDIATION')
                                      ? 'amber'
                                      : 'neutral'
                              }
                              size="xs"
                            >
                              {AUDIT_EVENT_TYPE_LABELS[
                                ev.eventType as AuditEventType
                              ] ?? ev.eventType}
                            </Badge>
                          </div>
                          <div className="text-[#0F172A] mt-1 leading-snug">
                            {ev.summary}
                          </div>
                          {rationaleCode && (
                            <div className="mt-1 text-[11px] text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] rounded px-2 py-0.5 inline-block">
                              <span className="font-mono font-semibold">
                                {rationaleCode}
                              </span>
                              {rationaleNote ? ` — ${rationaleNote}` : ''}
                            </div>
                          )}
                        </td>

                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="font-medium text-[#0F172A]">
                            {ev.actorName}
                          </div>
                          <div className="text-[11px] text-[#64748B]">
                            {ACTOR_ROLE_LABELS[ev.actorRole as ActorRole] ??
                              ev.actorRole}
                          </div>
                        </td>

                        <td
                          className="py-2.5 px-3 whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {ev.assetId ? (
                            <Link
                              href={`/assets/${encodeURIComponent(ev.assetId)}`}
                              className="inline-flex items-center gap-1 font-mono text-[11px] text-[#2563EB] hover:underline"
                            >
                              {ev.assetId}
                              <ArrowRight className="h-3 w-3" />
                            </Link>
                          ) : (
                            <span className="font-mono text-[11px] text-[#475569]">
                              {ev.entityType}:{ev.entityId}
                            </span>
                          )}
                        </td>

                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#F8FAFC] border border-[#E2E8F0] font-mono text-[10.5px] text-[#334155] tabular-nums">
                            <Link2 className="h-3 w-3 text-[#059669]" />
                            <span className="text-[#64748B]">
                              {shortHash(ev.prevHash, 8)}
                            </span>
                            <span className="text-[#94A3B8]">→</span>
                            <span className="font-semibold text-[#0F172A]">
                              {shortHash(ev.eventHash, 8)}
                            </span>
                          </span>
                        </td>

                        <td className="py-2.5 px-3 text-right whitespace-nowrap font-mono text-[11px] tabular-nums">
                          <div className="text-[#0F172A]">
                            {formatRelativeTime(ev.createdAt)}
                          </div>
                          <div className="text-[10px] text-[#64748B]">
                            until {formatDateShort(ev.retainUntil)}
                          </div>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-[#F8FAFC]">
                          <td colSpan={6} className="px-4 py-3 space-y-2">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 font-mono text-[10.5px] text-[#334155]">
                              <div className="p-2 rounded bg-white border border-[#E2E8F0] break-all">
                                <span className="text-[#64748B]">
                                  prev_hash:{' '}
                                </span>
                                {ev.prevHash}
                              </div>
                              <div className="p-2 rounded bg-white border border-[#E2E8F0] break-all">
                                <span className="text-[#64748B]">
                                  event_hash:{' '}
                                </span>
                                {ev.eventHash}
                              </div>
                            </div>
                            <div>
                              <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#64748B] mb-1">
                                Sealed Event Payload ({ev.retentionRegime})
                              </div>
                              <pre className="p-2.5 rounded bg-white border border-[#E2E8F0] font-mono text-[11px] text-[#334155] overflow-x-auto">
                                {JSON.stringify(ev.payload, null, 2)}
                              </pre>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
