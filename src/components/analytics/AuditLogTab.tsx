'use client';

import * as React from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import {
  ChevronDown,
  ChevronRight,
  Download,
  Search,
  ShieldCheck,
} from 'lucide-react';
import {
  ACTOR_ROLE_LABELS,
  ACTOR_ROLE_VALUES,
  AUDIT_EVENT_TYPE_LABELS,
  AUDIT_EVENT_TYPE_VALUES,
  type ActorRole,
  type AuditEventType,
} from '@/lib/domain/enums';
import type {
  AssetSummaryDTO,
  AuditChainVerification,
  AuditEventDTO,
} from '@/lib/domain/types';
import { formatDateShort, formatRelativeTime, shortHash } from '@/lib/utils';
import {
  Button,
  Input,
  Select,
  SimpleTooltip,
  StatusDot,
  type StatusDotTone,
} from '@/components/ui';
import { useWorkspace } from '@/components/shell';

interface AuditLogTabProps {
  events: AuditEventDTO[];
  verification: AuditChainVerification | null;
  loading: boolean;
  exporting?: boolean;
  onVerifyChain?: () => Promise<AuditChainVerification | null>;
  onDownloadExaminerJson?: () => Promise<void>;
}

function getActionDotTone(eventType: AuditEventType): StatusDotTone {
  if (
    eventType === 'ASSET_APPROVED' ||
    eventType === 'ASSET_BATCH_APPROVED'
  ) {
    return 'success';
  }
  if (
    eventType === 'DRIFT_DETECTED' ||
    eventType === 'ASSET_REJECTED' ||
    eventType === 'ASSET_MARKED_STALE' ||
    eventType === 'RATE_CARD_CASCADE_TRIGGERED' ||
    eventType === 'ASSET_EXPIRED'
  ) {
    return 'danger';
  }
  if (
    eventType === 'FINDING_DISMISSED' ||
    eventType === 'ASSET_ESCALATED_LEGAL' ||
    eventType === 'REMEDIATION_NOTICE_SENT' ||
    eventType === 'ASSET_CHANGES_REQUESTED'
  ) {
    return 'warning';
  }
  return 'neutral';
}

function formatReadableEntity(
  ev: AuditEventDTO,
  assetsById: Map<string, AssetSummaryDTO>,
): { primary: string; rawId: string } {
  if (ev.assetId) {
    const asset = assetsById.get(ev.assetId);
    if (asset) {
      return {
        primary: `${asset.assetCode} · ${asset.title}`,
        rawId: `${ev.entityType}:${ev.entityId} (Asset ${ev.assetId})`,
      };
    }
    return {
      primary: ev.assetId,
      rawId: `${ev.entityType}:${ev.entityId}`,
    };
  }

  switch (ev.entityType) {
    case 'RATE_CARD':
      return {
        primary: `Rate card (${ev.entityId})`,
        rawId: `RATE_CARD:${ev.entityId}`,
      };
    case 'RULE':
      return {
        primary: `Policy rule ${ev.entityId}`,
        rawId: `RULE:${ev.entityId}`,
      };
    case 'AFFILIATE_PARTNER':
      return {
        primary: `Partner ${ev.entityId}`,
        rawId: `AFFILIATE_PARTNER:${ev.entityId}`,
      };
    case 'DRIFT_EVENT':
      return {
        primary: `Drift alert ${ev.entityId}`,
        rawId: `DRIFT_EVENT:${ev.entityId}`,
      };
    case 'REVIEWER':
      return {
        primary: `Reviewer ${ev.entityId}`,
        rawId: `REVIEWER:${ev.entityId}`,
      };
    case 'WORKSPACE':
      return {
        primary: 'Workspace ledger',
        rawId: `WORKSPACE:${ev.entityId}`,
      };
    default:
      return {
        primary: ev.entityId,
        rawId: `${ev.entityType}:${ev.entityId}`,
      };
  }
}

export function AuditLogTab({
  events,
  verification,
  loading,
  exporting = false,
  onVerifyChain,
  onDownloadExaminerJson,
}: AuditLogTabProps) {
  const { workspaceAssets } = useWorkspace();
  const [search, setSearch] = React.useState('');
  const [eventTypeFilter, setEventTypeFilter] = React.useState<string>('ALL');
  const [roleFilter, setRoleFilter] = React.useState<string>('ALL');
  const [expandedId, setExpandedId] = React.useState<string | null>(null);
  const [verifying, setVerifying] = React.useState(false);
  const [localVerification, setLocalVerification] =
    React.useState<AuditChainVerification | null>(null);
  const [localExporting, setLocalExporting] = React.useState(false);

  React.useEffect(() => {
    setLocalVerification(verification);
  }, [verification]);

  const activeVerification = localVerification ?? verification;

  const handleVerifyChainClick = async () => {
    setVerifying(true);
    try {
      let result: AuditChainVerification | null = null;
      if (onVerifyChain) {
        result = await onVerifyChain();
      } else {
        const res = await fetch('/api/audit', { cache: 'no-store' });
        if (!res.ok) {
          throw new Error(`Chain verification failed (HTTP ${res.status})`);
        }
        const data = (await res.json()) as {
          verification?: AuditChainVerification;
        };
        result = data.verification ?? null;
      }

      if (result) {
        setLocalVerification(result);
        if (result.valid) {
          toast.success('SHA-256 chain verified', {
            description: `All ${result.totalEvents} audit entries verified unbroken${result.latestEventHash ? ` (head ${shortHash(result.latestEventHash, 10)})` : ''}.`,
          });
        } else {
          toast.error('Audit chain integrity break detected', {
            description: `Hash mismatch detected at entry #${result.brokenSeqNo}.`,
          });
        }
      }
    } catch (err) {
      toast.error('Unable to verify SHA-256 chain', {
        description:
          err instanceof Error ? err.message : 'Verification request failed.',
      });
    } finally {
      setVerifying(false);
    }
  };

  const handleDownloadClick = async () => {
    if (onDownloadExaminerJson) {
      await onDownloadExaminerJson();
      return;
    }
    setLocalExporting(true);
    try {
      const res = await fetch('/api/audit/export?download=1', {
        cache: 'no-store',
      });
      if (!res.ok) {
        throw new Error(`Export failed (HTTP ${res.status})`);
      }
      const packet: unknown = await res.json();
      const blob = new Blob([JSON.stringify(packet, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `clearpath-examiner-packet-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success('Examiner JSON exported');
    } catch (err) {
      toast.error('Failed to download Examiner JSON', {
        description:
          err instanceof Error ? err.message : 'Export request failed.',
      });
    } finally {
      setLocalExporting(false);
    }
  };

  const assetsById = React.useMemo(() => {
    const map = new Map<string, AssetSummaryDTO>();
    for (const a of workspaceAssets) {
      map.set(a.id, a);
    }
    return map;
  }, [workspaceAssets]);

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

  return (
    <div className="space-y-4">
      {/* Cryptographic Hash-Chain Integrity & Examiner Export Bar */}
      <div className="rounded-lg border border-line bg-canvas px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-3 flex-wrap">
            {activeVerification ? (
              <StatusDot
                tone={activeVerification.valid ? 'success' : 'danger'}
                emphasis="semantic"
                label={
                  <span className="tabular-nums">
                    {activeVerification.valid
                      ? `SHA-256 Chain Verified · ${activeVerification.totalEvents} entries`
                      : `Integrity break at entry #${activeVerification.brokenSeqNo}`}
                  </span>
                }
              />
            ) : (
              <StatusDot
                tone="neutral"
                label="Loading SHA-256 audit chain..."
              />
            )}
            {activeVerification?.latestEventHash && (
              <SimpleTooltip
                content={
                  <span className="font-mono text-[11px] break-all">
                    Head SHA-256: {activeVerification.latestEventHash}
                  </span>
                }
              >
                <span className="font-mono text-[11px] text-ink-tertiary cursor-default">
                  head {shortHash(activeVerification.latestEventHash, 10)}
                </span>
              </SimpleTooltip>
            )}
          </div>
          <div className="text-xs text-ink-tertiary tabular-nums">
            25-month immutable retention · Reg B / Reg Z / Reg N
            {activeVerification?.verifiedAt
              ? ` · Verified ${formatRelativeTime(activeVerification.verifiedAt)}`
              : ''}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            variant="outline"
            size="sm"
            loading={verifying}
            disabled={loading}
            onClick={() => void handleVerifyChainClick()}
          >
            <ShieldCheck className="h-3.5 w-3.5 text-ink-tertiary" />
            Verify SHA-256 Chain
          </Button>
          <Button
            variant="primary"
            size="sm"
            loading={exporting || localExporting}
            disabled={loading}
            onClick={() => void handleDownloadClick()}
          >
            <Download className="h-3.5 w-3.5" />
            Download Examiner JSON
          </Button>
        </div>
      </div>

      {/* Search & Filter Controls */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search
            className="h-3.5 w-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search actor, summary, target, or hash..."
            className="pl-8"
            aria-label="Search audit events"
          />
        </div>

        <div className="w-48">
          <Select
            aria-label="Filter by audit action"
            value={eventTypeFilter}
            onChange={(e) => setEventTypeFilter(e.target.value)}
          >
            <option value="ALL">All actions</option>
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
          >
            <option value="ALL">All roles</option>
            {ACTOR_ROLE_VALUES.map((role) => (
              <option key={role} value={role}>
                {ACTOR_ROLE_LABELS[role]}
              </option>
            ))}
          </Select>
        </div>

        <span className="ml-auto text-xs text-ink-tertiary tabular-nums">
          {filteredEvents.length} of {events.length} entries
        </span>
      </div>

      {/* Strict 5-Column Fixed-Layout Table (Zero Right-Column Clipping) */}
      <div className="rounded-lg border border-line bg-surface overflow-hidden">
        {loading ? (
          <div className="p-5 space-y-2">
            {[1, 2, 3, 4, 5].map((i) => (
              <div
                key={i}
                className="h-11 rounded-md bg-canvas animate-pulse"
              />
            ))}
          </div>
        ) : filteredEvents.length === 0 ? (
          <div className="py-12 px-6 text-center text-xs text-ink-tertiary">
            No audit entries match your filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="table-fixed w-full min-w-[780px] border-collapse text-left">
            <thead>
              <tr className="border-b border-line bg-canvas text-xs font-medium text-ink-tertiary">
                <th scope="col" className="w-[130px] py-2.5 px-4 font-medium">
                  Time
                </th>
                <th scope="col" className="w-[150px] py-2.5 px-3 font-medium">
                  Actor
                </th>
                <th scope="col" className="w-[170px] py-2.5 px-3 font-medium">
                  Action
                </th>
                <th scope="col" className="py-2.5 px-3 font-medium">
                  Target
                </th>
                <th
                  scope="col"
                  className="w-[130px] py-2.5 px-4 font-medium text-right"
                >
                  Integrity
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-subtle text-xs">
              {filteredEvents.map((ev) => {
                const isExpanded = expandedId === ev.id;
                const actionLabel =
                  AUDIT_EVENT_TYPE_LABELS[ev.eventType as AuditEventType] ??
                  ev.eventType;
                const roleLabel =
                  ACTOR_ROLE_LABELS[ev.actorRole as ActorRole] ?? ev.actorRole;
                const entity = formatReadableEntity(ev, assetsById);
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
                      onClick={() => setExpandedId(isExpanded ? null : ev.id)}
                      className="hover:bg-canvas transition-colors duration-100 cursor-pointer"
                    >
                      {/* Col 1: Time (w-[130px]) */}
                      <td className="w-[130px] py-3 px-4 align-top">
                        <SimpleTooltip
                          content={`Entry #${ev.seqNo} · ${new Date(ev.createdAt).toLocaleString()} · Retain until ${formatDateShort(ev.retainUntil)}`}
                        >
                          <div className="inline-flex items-center gap-1.5 text-ink-secondary tabular-nums max-w-full">
                            {isExpanded ? (
                              <ChevronDown className="h-3.5 w-3.5 text-ink-muted shrink-0" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5 text-ink-muted shrink-0" />
                            )}
                            <span className="truncate">
                              {formatRelativeTime(ev.createdAt)}
                            </span>
                          </div>
                        </SimpleTooltip>
                      </td>

                      {/* Col 2: Actor (w-[150px]) */}
                      <td className="w-[150px] py-3 px-3 align-top">
                        <div className="font-medium text-ink truncate">
                          {ev.actorName}
                        </div>
                        <div className="text-[11px] text-ink-tertiary truncate">
                          {roleLabel}
                        </div>
                      </td>

                      {/* Col 3: Action (w-[170px]) */}
                      <td className="w-[170px] py-3 px-3 align-top">
                        <StatusDot
                          tone={getActionDotTone(ev.eventType)}
                          label={
                            <span className="truncate block max-w-[132px] text-xs text-ink font-medium">
                              {actionLabel}
                            </span>
                          }
                          className="max-w-full"
                        />
                      </td>

                      {/* Col 4: Target (fluid) */}
                      <td className="py-3 px-3 align-top min-w-0">
                        <SimpleTooltip
                          align="start"
                          content={
                            <div className="space-y-1 max-w-xs">
                              <div className="font-mono text-[10.5px] break-all">
                                {entity.rawId}
                              </div>
                              <div className="text-[11px] font-normal">
                                {ev.summary}
                              </div>
                            </div>
                          }
                        >
                          <div className="min-w-0">
                            {ev.assetId ? (
                              <Link
                                href={`/assets/${encodeURIComponent(ev.assetId)}`}
                                onClick={(e) => e.stopPropagation()}
                                className="block font-medium text-ink hover:underline truncate"
                              >
                                {entity.primary}
                              </Link>
                            ) : (
                              <div className="font-medium text-ink truncate">
                                {entity.primary}
                              </div>
                            )}
                            <div className="text-[11.5px] text-ink-tertiary truncate mt-0.5">
                              {ev.summary}
                            </div>
                          </div>
                        </SimpleTooltip>
                      </td>

                      {/* Col 5: Integrity (w-[130px]) */}
                      <td className="w-[130px] py-3 px-4 align-top text-right">
                        <SimpleTooltip
                          align="end"
                          content={
                            <div className="font-mono text-[10.5px] space-y-1 break-all">
                              <div>prev: {ev.prevHash}</div>
                              <div>hash: {ev.eventHash}</div>
                            </div>
                          }
                        >
                          <span className="inline-block font-mono text-[11px] text-ink-secondary tabular-nums truncate max-w-full">
                            {shortHash(ev.eventHash, 8)}
                          </span>
                        </SimpleTooltip>
                      </td>
                    </tr>

                    {isExpanded && (
                      <tr className="bg-canvas">
                        <td colSpan={5} className="px-5 py-4 space-y-3">
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px]">
                            <div className="p-2.5 rounded-md bg-surface border border-line font-mono text-ink-secondary break-all">
                              <span className="text-ink-tertiary">
                                prev_hash:{' '}
                              </span>
                              {ev.prevHash}
                            </div>
                            <div className="p-2.5 rounded-md bg-surface border border-line font-mono text-ink-secondary break-all">
                              <span className="text-ink-tertiary">
                                event_hash:{' '}
                              </span>
                              {ev.eventHash}
                            </div>
                          </div>

                          {rationaleCode && (
                            <div className="p-2.5 rounded-md bg-warning-bg border border-warning-border text-xs text-warning-text">
                              <span className="font-medium">
                                Override rationale ({rationaleCode}):
                              </span>{' '}
                              {rationaleNote || 'Recorded by reviewer.'}
                            </div>
                          )}

                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px] text-ink-tertiary">
                              <span>
                                Sealed payload · Entry #{ev.seqNo} (
                                {entity.rawId})
                              </span>
                              <span className="tabular-nums">
                                Retain until {formatDateShort(ev.retainUntil)}
                              </span>
                            </div>
                            <pre className="p-3 rounded-md bg-surface border border-line font-mono text-[11px] text-ink-secondary overflow-x-auto">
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
      </div>
    </div>
  );
}
