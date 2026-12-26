'use client';

import * as React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Globe,
  Mail,
  MessageSquare,
  Search,
  Share2,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { CHANNEL_LABELS, PRODUCT_LABELS } from '@/lib/domain/enums';
import type {
  AssetSummaryDTO,
  AssetVersionDTO,
} from '@/lib/domain/types';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';

interface ChannelPreviewProps {
  asset: AssetSummaryDTO;
  version: AssetVersionDTO;
  liveText: string;
  isDraftPreview: boolean;
}

function MeterBar({
  label,
  current,
  limit,
  unit = 'c',
}: {
  label: string;
  current: number;
  limit: number;
  unit?: string;
}) {
  const over = current > limit;
  const pct = Math.min(100, Math.round((current / limit) * 100));
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-[#334155]">{label}</span>
        <span
          className={cn(
            'font-mono text-[11px] font-semibold tabular-nums',
            over ? 'text-[#DC2626]' : 'text-[#047857]',
          )}
        >
          {current} / {limit}
          {unit} {over ? `(+${current - limit} TRUNCATED)` : 'OK'}
        </span>
      </div>
      <div className="h-2 rounded-full bg-[#E2E8F0] overflow-hidden">
        <div
          className={cn(
            'h-full rounded-full transition-all',
            over ? 'bg-[#DC2626]' : pct > 85 ? 'bg-[#D97706]' : 'bg-[#059669]',
          )}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

function ComplianceCheckRow({
  label,
  detail,
  pass,
  citation,
}: {
  label: string;
  detail: string;
  pass: boolean;
  citation?: string;
}) {
  return (
    <div
      className={cn(
        'px-3 py-2 rounded-md border flex items-start justify-between gap-3',
        pass
          ? 'bg-[#ECFDF5]/60 border-[#A7F3D0]'
          : 'bg-[#FEF2F2]/70 border-[#FECACA]',
      )}
    >
      <div className="flex items-start gap-2 min-w-0">
        {pass ? (
          <CheckCircle2 className="h-4 w-4 text-[#059669] shrink-0 mt-0.5" />
        ) : (
          <XCircle className="h-4 w-4 text-[#DC2626] shrink-0 mt-0.5" />
        )}
        <div className="min-w-0">
          <div
            className={cn(
              'text-xs font-semibold',
              pass ? 'text-[#065F46]' : 'text-[#991B1B]',
            )}
          >
            {label}
          </div>
          <div className="text-[11.5px] text-[#475569] mt-0.5">{detail}</div>
        </div>
      </div>
      {citation && (
        <span className="font-mono text-[10px] text-[#64748B] shrink-0">
          {citation}
        </span>
      )}
    </div>
  );
}

function splitSearchFields(
  text: string,
  channelFields?: AssetSummaryDTO['metadata']['channelFields'],
) {
  if (channelFields?.headline || channelFields?.description) {
    return {
      headline: channelFields.headline ?? text.split('|')[0]?.trim() ?? text,
      description:
        channelFields.description ??
        text.split('|').slice(1).join('|').trim() ??
        '',
      displayUrl: channelFields.displayUrl ?? 'clearpath.com/offers',
    };
  }
  const parts = text.split('|').map((p) => p.trim());
  if (parts.length >= 2) {
    return {
      headline: parts[0],
      description: parts.slice(1).join(' | '),
      displayUrl: 'clearpath.com/offers',
    };
  }
  const lines = text.split('\n').filter(Boolean);
  return {
    headline: lines[0] ?? text,
    description: lines.slice(1).join(' ') || text,
    displayUrl: 'clearpath.com/offers',
  };
}

export function ChannelPreview({
  asset,
  version,
  liveText,
  isDraftPreview,
}: ChannelPreviewProps) {
  const cf = asset.metadata?.channelFields;
  const claims = version.extractedClaims;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC]">
        <div className="flex items-center gap-2 text-xs text-[#334155]">
          <Badge tone="slate" size="xs">
            {CHANNEL_LABELS[asset.channel]}
          </Badge>
          <span className="text-[#64748B]">
            FTC .com Disclosures & channel-constraint simulator
          </span>
        </div>
        {isDraftPreview && (
          <Badge tone="blue" size="xs">
            Live Working Draft Preview
          </Badge>
        )}
      </div>

      {/* 1. PAID SEARCH — Google Search Card + Headline 30c / Desc 90c Truncation */}
      {asset.channel === 'PAID_SEARCH' && (() => {
        const { headline, description, displayUrl } = splitSearchFields(
          liveText,
          isDraftPreview ? undefined : cf,
        );
        const hOver = headline.length > 30;
        const dOver = description.length > 90;

        return (
          <div className="space-y-4">
            <div className="rounded-lg border border-[#E2E8F0] bg-white p-5 space-y-3 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                <Search className="h-3.5 w-3.5" />
                Google Search Result Rendering
              </div>

              <div className="rounded-md border border-[#E2E8F0] p-4 bg-[#FAFAFA] max-w-[600px]">
                <div className="flex items-center gap-1.5 text-xs text-[#202124]">
                  <span className="font-bold">Sponsored</span>
                  <span className="text-[#5F6368]">·</span>
                  <span className="text-[#4D5156]">{displayUrl}</span>
                </div>
                <div className="mt-1 text-[18px] leading-snug font-normal text-[#1A0DAB]">
                  <span>{headline.slice(0, 30)}</span>
                  {hOver && (
                    <span className="bg-[#FEE2E2] text-[#B91C1C] line-through decoration-[#DC2626] px-0.5 rounded-sm">
                      {headline.slice(30)}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-[13.5px] leading-relaxed text-[#4D5156]">
                  <span>{description.slice(0, 90)}</span>
                  {dOver && (
                    <span className="bg-[#FEE2E2] text-[#B91C1C] line-through decoration-[#DC2626] px-0.5 rounded-sm">
                      {description.slice(90)}
                    </span>
                  )}
                </p>
              </div>
            </div>

            <div className="rounded-lg border border-[#E2E8F0] bg-white p-4 space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
                Paid Search Character Truncation Limits (CHAN-TRUNC-01)
              </h3>
              <MeterBar label="Headline Limit (<= 30c)" current={headline.length} limit={30} />
              <MeterBar label="Description Limit (<= 90c)" current={description.length} limit={90} />
            </div>
          </div>
        );
      })()}

      {/* 2. SMS — Mobile Phone Bubble + 160c Meter + TCPA 8am–9pm + Reply STOP */}
      {asset.channel === 'SMS' && (() => {
        const charCount = liveText.length;
        const segments = Math.max(1, Math.ceil(charCount / 160));
        const sendHour = cf?.sendHourLocal;
        const sendTimeLabel =
          cf?.sendTimeLocal ||
          (typeof sendHour === 'number' ? `${sendHour}:00 local` : 'Not specified');
        const quietHoursViolation =
          typeof sendHour === 'number' && (sendHour < 8 || sendHour >= 21);
        const hasStop = /\bstop\b/i.test(liveText) || claims.hasStopOptOut;

        return (
          <div className="space-y-4">
            {/* Phone Frame */}
            <div className="max-w-[360px] mx-auto rounded-[24px] border-2 border-[#CBD5E1] bg-[#F8FAFC] p-3 shadow-sm">
              <div className="flex items-center justify-between px-2 pb-2 border-b border-[#E2E8F0] text-[11px] text-[#64748B]">
                <span className="font-semibold text-[#0F172A] flex items-center gap-1.5">
                  <MessageSquare className="h-3.5 w-3.5 text-[#2563EB]" />
                  ClearPath Financial
                </span>
                <span className="font-mono tabular-nums">{sendTimeLabel}</span>
              </div>

              <div className="py-4 px-1">
                <div className="rounded-2xl rounded-tl-sm bg-white border border-[#E2E8F0] px-3.5 py-2.5 text-[13px] leading-relaxed text-[#0F172A] shadow-[0_1px_2px_rgba(15,23,42,0.04)] whitespace-pre-wrap break-words">
                  {liveText}
                </div>
                <div className="mt-1.5 flex items-center justify-between px-1 text-[10.5px] font-mono text-[#64748B] tabular-nums">
                  <span>
                    {charCount}c · {segments} SMS segment{segments === 1 ? '' : 's'}
                  </span>
                  <span>{cf?.timezone ?? 'Recipient Local'}</span>
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-[#E2E8F0] bg-white p-4 space-y-3">
              <MeterBar label="SMS Single-Segment Limit (<= 160c)" current={charCount} limit={160} />

              <ComplianceCheckRow
                label={
                  quietHoursViolation
                    ? `TCPA Quiet Hours Alert (${sendTimeLabel})`
                    : `TCPA Send-Time Window Verified (${sendTimeLabel})`
                }
                detail={
                  quietHoursViolation
                    ? 'Scheduled outside permitted 8:00 AM – 9:00 PM recipient local time window.'
                    : 'Scheduled within permissible 8:00 AM – 9:00 PM recipient local hours.'
                }
                pass={!quietHoursViolation}
                citation="47 CFR § 64.1200"
              />

              <ComplianceCheckRow
                label={
                  hasStop
                    ? 'Opt-Out Mechanism Detected ("Reply STOP")'
                    : 'Missing Required Opt-Out Instruction ("Reply STOP")'
                }
                detail={
                  hasStop
                    ? 'SMS copy contains clear STOP revocation instruction.'
                    : 'FCC 26-67 (eff. Nov 25, 2026) requires clear, exclusive opt-out revocation notice.'
                }
                pass={hasStop}
                citation="FCC 26-67"
              />
            </div>
          </div>
        );
      })()}

      {/* 3. EMAIL — Inbox Card + Subject Check + Postal Address + Unsubscribe */}
      {asset.channel === 'EMAIL' && (() => {
        const subject = cf?.subject || asset.title;
        const deceptiveSubject =
          /\b(final notice|urgent action|re:\s*approved|pre-?approved notice|account suspended)\b/i.test(
            subject,
          );
        const hasPostal =
          cf?.hasPhysicalAddress === true ||
          claims.hasPhysicalAddress ||
          /\b(\d{2,5}\s+[a-z0-9.\s]+(st|street|ave|avenue|blvd|rd|suite|ste|way|dr|floor)|clearpath financial.*\d{5})\b/i.test(
            liveText,
          );
        const hasUnsub =
          cf?.hasUnsubscribeLink === true ||
          claims.hasUnsubscribe ||
          /\b(unsubscribe|opt[\s-]?out|manage email preferences)\b/i.test(
            liveText,
          );

        return (
          <div className="space-y-4">
            <div className="rounded-lg border border-[#E2E8F0] bg-white overflow-hidden shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
              <div className="px-4 py-3 border-b border-[#E2E8F0] bg-[#F8FAFC] space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F172A]">
                    <Mail className="h-3.5 w-3.5 text-[#64748B]" />
                    {cf?.senderName || 'ClearPath Financial <offers@clearpath.com>'}
                  </span>
                  <Badge
                    tone={deceptiveSubject ? 'rose' : 'emerald'}
                    size="xs"
                  >
                    {deceptiveSubject ? 'Deceptive Subject Flag' : 'Subject OK'}
                  </Badge>
                </div>
                <div className="text-[13.5px] font-semibold text-[#0F172A]">
                  Subject: {subject}
                </div>
                {cf?.preheader && (
                  <div className="text-xs text-[#64748B]">
                    Preheader: {cf.preheader}
                  </div>
                )}
              </div>

              <div className="p-4 text-[13.5px] leading-relaxed text-[#0F172A] whitespace-pre-wrap break-words">
                {liveText}
              </div>

              <div className="px-4 py-2.5 border-t border-[#F1F5F9] bg-[#F8FAFC] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64748B]">
                <span>ClearPath Financial, LLC · NMLS #194820</span>
                <span className="font-mono">
                  {hasUnsub ? 'Unsubscribe link present' : 'Missing unsubscribe'} ·{' '}
                  {hasPostal ? 'Postal address present' : 'Missing postal address'}
                </span>
              </div>
            </div>

            <div className="space-y-2">
              <ComplianceCheckRow
                label={
                  deceptiveSubject
                    ? 'CAN-SPAM Deceptive Subject Header Triggered'
                    : 'CAN-SPAM Subject Line Accurate'
                }
                detail={
                  deceptiveSubject
                    ? 'Subject line uses misleading urgency/approval language prohibited under 15 U.S.C. § 7704(a)(2).'
                    : 'No deceptive "FINAL NOTICE" or false "RE: Approved" header cues detected.'
                }
                pass={!deceptiveSubject}
                citation="15 U.S.C. § 7704"
              />
              <ComplianceCheckRow
                label={
                  hasPostal
                    ? 'Physical Postal Address Verified'
                    : 'Missing Valid Physical Postal Address'
                }
                detail={
                  hasPostal
                    ? 'Commercial email footer includes ClearPath Financial street address.'
                    : 'Commercial emails must display a valid physical postal address.'
                }
                pass={hasPostal}
                citation="15 U.S.C. § 7704(a)(5)"
              />
              <ComplianceCheckRow
                label={
                  hasUnsub
                    ? 'Clear Opt-Out / Unsubscribe Notice Present'
                    : 'Missing Conspicuous Unsubscribe Mechanism'
                }
                detail={
                  hasUnsub
                    ? 'Recipient can opt out of future commercial messages clearly.'
                    : 'Add an explicit unsubscribe link or opt-out footer notice.'
                }
                pass={hasUnsub}
                citation="15 U.S.C. § 7704(a)(3)"
              />
            </div>
          </div>
        );
      })()}

      {/* 4. PAID SOCIAL */}
      {asset.channel === 'PAID_SOCIAL' && (() => {
        const hasSpecialAd = cf?.specialAdCategory === true;
        return (
          <div className="space-y-4">
            <div className="max-w-[460px] mx-auto rounded-lg border border-[#E2E8F0] bg-white overflow-hidden shadow-sm">
              <div className="px-4 py-3 border-b border-[#F1F5F9] flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="h-8 w-8 rounded-full bg-[#0F172A] text-white text-xs font-semibold inline-flex items-center justify-center">
                    CP
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-[#0F172A]">
                      ClearPath Financial
                    </div>
                    <div className="text-[11px] text-[#64748B]">
                      Sponsored · {cf?.platform ?? 'META'}
                    </div>
                  </div>
                </div>
                <Share2 className="h-4 w-4 text-[#94A3B8]" />
              </div>

              <div className="p-4 text-[13.5px] leading-relaxed text-[#0F172A] whitespace-pre-wrap break-words">
                {liveText}
              </div>

              <div className="px-4 py-2.5 bg-[#F8FAFC] border-t border-[#E2E8F0] flex items-center justify-between">
                <span className="text-xs font-medium text-[#334155]">
                  clearpath.com · {PRODUCT_LABELS[asset.product]}
                </span>
                <span className="px-2.5 py-1 rounded bg-[#0F172A] text-white text-[11px] font-medium">
                  Check Rates
                </span>
              </div>
            </div>

            <ComplianceCheckRow
              label={
                hasSpecialAd
                  ? 'Special Ad Category (Credit / Housing) Enabled'
                  : 'Special Ad Category NOT Enabled for Paid Social Credit Ad'
              }
              detail={
                hasSpecialAd
                  ? 'Platform audience targeting is locked to ECOA / Fair Housing compliant parameters.'
                  : 'Credit and housing ads on Meta/social channels require Special Ad Category enabled to prevent unlawful demographic targeting.'
              }
              pass={hasSpecialAd}
              citation="12 CFR § 1002.4(b)"
            />
          </div>
        );
      })()}

      {/* 5. AFFILIATE PAGE / OWNED WEB */}
      {(asset.channel === 'AFFILIATE_PAGE' || asset.channel === 'OWNED_WEB') && (() => {
        const position = cf?.disclosurePosition ?? (asset.channel === 'OWNED_WEB' ? 'INLINE' : 'NONE');
        const positionGood = position === 'ABOVE_FOLD' || position === 'INLINE';
        const hasCloaking = Boolean(version.securityTelemetry?.hasCloaking);

        return (
          <div className="space-y-4">
            <div className="rounded-lg border border-[#E2E8F0] bg-white overflow-hidden shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
              {/* Browser URL Chrome */}
              <div className="px-3.5 py-2 bg-[#F8FAFC] border-b border-[#E2E8F0] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Globe className="h-3.5 w-3.5 text-[#64748B] shrink-0" />
                  <span className="font-mono text-[11.5px] text-[#334155] truncate">
                    {cf?.monitoredUrl ||
                      asset.metadata?.sourceUrl ||
                      'https://clearpath.com/products'}
                  </span>
                </div>
                <Badge
                  tone={
                    hasCloaking
                      ? 'rose'
                      : positionGood
                        ? 'emerald'
                        : 'amber'
                  }
                  size="xs"
                >
                  Disclosure: {position}
                </Badge>
              </div>

              {/* Rate-Card Row / Editorial Block */}
              <div className="p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#F1F5F9]">
                  <div>
                    <div className="text-xs font-semibold text-[#0F172A]">
                      {asset.affiliatePartnerName
                        ? `${asset.affiliatePartnerName} — Partner Placement`
                        : `ClearPath Owned Web · ${PRODUCT_LABELS[asset.product]}`}
                    </div>
                    <div className="text-[11px] text-[#64748B]">
                      {cf?.placementType
                        ? `Placement: ${cf.placementType}`
                        : 'Consumer-facing web rate display'}
                    </div>
                  </div>
                  {asset.affiliatePartnerName && (
                    <span className="px-2.5 py-1 rounded bg-[#2563EB] text-white text-xs font-medium">
                      Check My Rate →
                    </span>
                  )}
                </div>

                <div className="text-[13.5px] leading-relaxed text-[#0F172A] whitespace-pre-wrap break-words">
                  {liveText}
                </div>
              </div>
            </div>

            {hasCloaking && (
              <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 flex items-start gap-2 text-xs text-[#991B1B]">
                <ShieldAlert className="h-4 w-4 text-[#DC2626] shrink-0 mt-0.5" />
                <div>
                  <strong>FTC .com Disclosures Violation (SEC-CLOAK-01):</strong>{' '}
                  Hidden CSS fine print (`font-size &lt; 8px`, `display:none`, or low-contrast styling) was stripped from consumer view. Inspect quarantined plain-text markup in the Findings tab.
                </div>
              </div>
            )}

            <ComplianceCheckRow
              label={`Disclosure Placement: ${position}`}
              detail={
                positionGood
                  ? 'Disclosures appear clearly and conspicuously adjacent to credit claims (above the fold / inline).'
                  : position === 'FOOTER'
                    ? 'Footer-buried disclosures fail FTC .com Disclosures & 16 CFR Part 255 clear-and-conspicuous proximity standards.'
                    : 'Required affiliate or statutory disclosures are hidden or missing near the primary claim.'
              }
              pass={positionGood && !hasCloaking}
              citation="16 CFR Part 255"
            />

            {asset.expiresAt && (
              <div className="px-3 py-2 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] flex items-center gap-2 text-xs text-[#475569]">
                <Clock className="h-3.5 w-3.5 text-[#64748B]" />
                <span>
                  Approval / Promo Expiration Target:{' '}
                  <strong className="font-mono tabular-nums text-[#0F172A]">
                    {new Date(asset.expiresAt).toLocaleDateString('en-US', {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    })}
                  </strong>
                </span>
              </div>
            )}

            {!positionGood && (
              <div className="px-3 py-2 rounded-md border border-[#FDE68A] bg-[#FFFBEB] flex items-start gap-2 text-xs text-[#92400E]">
                <AlertTriangle className="h-3.5 w-3.5 text-[#D97706] shrink-0 mt-0.5" />
                <span>
                  Move advertiser compensation and fee disclosures directly
                  above or inline with the primary CTA before final approval.
                </span>
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
}
