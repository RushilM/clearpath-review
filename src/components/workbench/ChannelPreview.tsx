'use client';

import * as React from 'react';
import {
  Clock,
  Globe,
  Mail,
  MessageSquare,
  Search,
  Share2,
  ShieldAlert,
} from 'lucide-react';
import { CHANNEL_LABELS, PRODUCT_LABELS } from '@/lib/domain/enums';
import { formatDisplayPartnerUrl } from '@/lib/domain/rewrite-guard';
import type { AssetSummaryDTO, AssetVersionDTO } from '@/lib/domain/types';
import { cn, formatDateShort } from '@/lib/utils';
import { StatusDot } from '@/components/ui';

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
  unit = ' chars',
}: {
  label: string;
  current: number;
  limit: number;
  unit?: string;
}) {
  const over = current > limit;
  const pct = Math.min(100, Math.round((current / limit) * 100));
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-ink-secondary">{label}</span>
        <span
          className={cn(
            'font-medium tabular-nums',
            over ? 'text-danger-text' : 'text-ink-tertiary',
          )}
        >
          {current} / {limit}
          {unit}
          {over ? ` (+${current - limit} truncated)` : ''}
        </span>
      </div>
      <div className="h-1.5 rounded-full bg-surface-subtle overflow-hidden">
        <div
          className={cn(
            'h-full rounded-full transition-all duration-150',
            over ? 'bg-danger' : pct > 85 ? 'bg-warning' : 'bg-ink',
          )}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

function CheckRow({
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
    <div className="px-4 py-3 rounded-lg border border-line bg-canvas flex items-start justify-between gap-4">
      <div className="space-y-1 min-w-0">
        <StatusDot
          tone={pass ? 'success' : 'danger'}
          emphasis="semantic"
          label={label}
        />
        <p className="text-xs text-ink-secondary pl-3 leading-relaxed">
          {detail}
        </p>
      </div>
      {citation && (
        <span className="text-xs text-ink-tertiary shrink-0 tabular-nums">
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
      displayUrl: channelFields.displayUrl ?? 'clearpathfinancial.com/offers',
    };
  }
  const parts = text.split('|').map((p) => p.trim());
  if (parts.length >= 2) {
    return {
      headline: parts[0],
      description: parts.slice(1).join(' | '),
      displayUrl: 'clearpathfinancial.com/offers',
    };
  }
  const lines = text.split('\n').filter(Boolean);
  return {
    headline: lines[0] ?? text,
    description: lines.slice(1).join(' ') || text,
    displayUrl: 'clearpathfinancial.com/offers',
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
      <div className="flex items-center justify-between gap-2 text-xs text-ink-tertiary">
        <span>
          {CHANNEL_LABELS[asset.channel]} rendering &amp; placement check
        </span>
        {isDraftPreview && (
          <StatusDot tone="info" label="Live draft preview" emphasis="semantic" />
        )}
      </div>

      {/* 1. PAID SEARCH */}
      {asset.channel === 'PAID_SEARCH' &&
        (() => {
          const { headline, description, displayUrl } = splitSearchFields(
            liveText,
            isDraftPreview ? undefined : cf,
          );
          const hOver = headline.length > 30;
          const dOver = description.length > 90;

          return (
            <div className="space-y-4">
              <div className="rounded-lg border border-line bg-surface p-5 space-y-3">
                <div className="flex items-center gap-1.5 text-xs font-medium text-ink-tertiary">
                  <Search className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Search result preview</span>
                </div>

                <div className="rounded-md border border-line-subtle p-4 bg-canvas">
                  <div className="flex items-center gap-1.5 text-xs text-ink-secondary">
                    <span className="font-semibold text-ink">Sponsored</span>
                    <span className="text-ink-muted">·</span>
                    <span>{displayUrl}</span>
                  </div>
                  <div className="mt-1 text-[17px] leading-snug font-medium text-info-text">
                    <span>{headline.slice(0, 30)}</span>
                    {hOver && (
                      <span className="bg-danger-bg text-danger-text line-through decoration-danger px-0.5 rounded-[3px]">
                        {headline.slice(30)}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-[13.5px] leading-relaxed text-ink-secondary">
                    <span>{description.slice(0, 90)}</span>
                    {dOver && (
                      <span className="bg-danger-bg text-danger-text line-through decoration-danger px-0.5 rounded-[3px]">
                        {description.slice(90)}
                      </span>
                    )}
                  </p>
                </div>
              </div>

              <div className="rounded-lg border border-line bg-surface p-4 space-y-3.5">
                <div className="text-xs font-medium text-ink">
                  Character truncation limits
                </div>
                <MeterBar
                  label="Headline limit (30 chars)"
                  current={headline.length}
                  limit={30}
                />
                <MeterBar
                  label="Description limit (90 chars)"
                  current={description.length}
                  limit={90}
                />
              </div>
            </div>
          );
        })()}

      {/* 2. SMS */}
      {asset.channel === 'SMS' &&
        (() => {
          const charCount = liveText.length;
          const segments = Math.max(1, Math.ceil(charCount / 160));
          const sendHour = cf?.sendHourLocal;
          const sendTimeLabel =
            cf?.sendTimeLocal ||
            (typeof sendHour === 'number'
              ? `${sendHour}:00 local`
              : 'Not specified');
          const quietHoursViolation =
            typeof sendHour === 'number' && (sendHour < 8 || sendHour >= 21);
          const hasStop = /\bstop\b/i.test(liveText) || claims.hasStopOptOut;

          return (
            <div className="space-y-4">
              <div className="max-w-[360px] mx-auto rounded-2xl border border-line bg-canvas p-3.5">
                <div className="flex items-center justify-between px-1 pb-2.5 border-b border-line-subtle text-xs text-ink-tertiary">
                  <span className="font-medium text-ink flex items-center gap-1.5">
                    <MessageSquare className="h-3.5 w-3.5 text-ink-tertiary" />
                    ClearPath Financial
                  </span>
                  <span className="tabular-nums">{sendTimeLabel}</span>
                </div>

                <div className="pt-3.5 pb-1">
                  <div className="rounded-xl rounded-tl-sm bg-surface border border-line px-3.5 py-2.5 text-[13px] leading-relaxed text-ink whitespace-pre-wrap break-words tabular-nums">
                    {liveText}
                  </div>
                  <div className="mt-2 flex items-center justify-between px-1 text-[11.5px] text-ink-tertiary tabular-nums">
                    <span>
                      {charCount} chars · {segments} segment
                      {segments === 1 ? '' : 's'}
                    </span>
                    <span>{cf?.timezone ?? 'Recipient local'}</span>
                  </div>
                </div>
              </div>

              <div className="rounded-lg border border-line bg-surface p-4 space-y-3">
                <MeterBar
                  label="Single-segment limit (160 chars)"
                  current={charCount}
                  limit={160}
                />
                <CheckRow
                  label={
                    quietHoursViolation
                      ? `Quiet hours violation (${sendTimeLabel})`
                      : `Send window verified (${sendTimeLabel})`
                  }
                  detail={
                    quietHoursViolation
                      ? 'Scheduled outside permitted 8:00 AM – 9:00 PM recipient local hours.'
                      : 'Scheduled within permissible 8:00 AM – 9:00 PM recipient local hours.'
                  }
                  pass={!quietHoursViolation}
                  citation="47 CFR § 64.1200"
                />
                <CheckRow
                  label={
                    hasStop
                      ? 'Opt-out instruction present ("Reply STOP")'
                      : 'Missing opt-out instruction ("Reply STOP")'
                  }
                  detail={
                    hasStop
                      ? 'SMS includes clear STOP revocation instruction.'
                      : 'FCC 26-67 requires an explicit, exclusive STOP opt-out notice.'
                  }
                  pass={hasStop}
                  citation="FCC 26-67"
                />
              </div>
            </div>
          );
        })()}

      {/* 3. EMAIL */}
      {asset.channel === 'EMAIL' &&
        (() => {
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
              <div className="rounded-lg border border-line bg-surface overflow-hidden">
                <div className="px-5 py-3.5 border-b border-line-subtle bg-canvas space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs text-ink-tertiary">
                    <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                      <Mail className="h-3.5 w-3.5 text-ink-tertiary" />
                      {cf?.senderName ||
                        'ClearPath Financial <offers@clearpath.com>'}
                    </span>
                    <StatusDot
                      tone={deceptiveSubject ? 'danger' : 'success'}
                      emphasis="semantic"
                      label={deceptiveSubject ? 'Flagged subject' : 'Subject clear'}
                    />
                  </div>
                  <div className="text-[14px] font-semibold text-ink">
                    {subject}
                  </div>
                  {cf?.preheader && (
                    <div className="text-xs text-ink-tertiary">
                      {cf.preheader}
                    </div>
                  )}
                </div>

                <div className="p-5 text-[14px] leading-relaxed text-ink whitespace-pre-wrap break-words tabular-nums">
                  {liveText}
                </div>

                <div className="px-5 py-2.5 border-t border-line-subtle bg-canvas flex flex-wrap items-center justify-between gap-2 text-xs text-ink-tertiary">
                  <span>ClearPath Financial, LLC · NMLS ID 194820</span>
                  <span>
                    {hasUnsub ? 'Unsubscribe present' : 'Missing unsubscribe'} ·{' '}
                    {hasPostal ? 'Postal address present' : 'Missing postal address'}
                  </span>
                </div>
              </div>

              <div className="space-y-2.5">
                <CheckRow
                  label={
                    deceptiveSubject
                      ? 'Misleading subject line'
                      : 'Subject line accurate'
                  }
                  detail={
                    deceptiveSubject
                      ? 'Subject uses misleading urgency language prohibited under CAN-SPAM.'
                      : 'No misleading urgency or false approval wording detected.'
                  }
                  pass={!deceptiveSubject}
                  citation="15 U.S.C. § 7704"
                />
                <CheckRow
                  label={
                    hasPostal
                      ? 'Physical postal address verified'
                      : 'Missing physical postal address'
                  }
                  detail={
                    hasPostal
                      ? 'Footer includes ClearPath Financial street address.'
                      : 'Commercial emails must display a valid physical postal address.'
                  }
                  pass={hasPostal}
                  citation="15 U.S.C. § 7704(a)(5)"
                />
                <CheckRow
                  label={
                    hasUnsub
                      ? 'Unsubscribe mechanism present'
                      : 'Missing unsubscribe link'
                  }
                  detail={
                    hasUnsub
                      ? 'Recipients can opt out clearly from commercial emails.'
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
      {asset.channel === 'PAID_SOCIAL' &&
        (() => {
          const hasSpecialAd = cf?.specialAdCategory === true;
          return (
            <div className="space-y-4">
              <div className="max-w-[460px] mx-auto rounded-lg border border-line bg-surface overflow-hidden">
                <div className="px-4 py-3 border-b border-line-subtle flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="h-8 w-8 rounded-full bg-primary text-surface text-xs font-semibold inline-flex items-center justify-center">
                      CP
                    </div>
                    <div>
                      <div className="text-xs font-semibold text-ink">
                        ClearPath Financial
                      </div>
                      <div className="text-[11.5px] text-ink-tertiary">
                        Sponsored · {cf?.platform ?? 'Social'}
                      </div>
                    </div>
                  </div>
                  <Share2 className="h-3.5 w-3.5 text-ink-muted" />
                </div>

                <div className="p-4 text-[14px] leading-relaxed text-ink whitespace-pre-wrap break-words tabular-nums">
                  {liveText}
                </div>

                <div className="px-4 py-2.5 bg-canvas border-t border-line-subtle flex items-center justify-between">
                  <span className="text-xs font-medium text-ink-secondary">
                    clearpathfinancial.com · {PRODUCT_LABELS[asset.product]}
                  </span>
                  <span className="px-2.5 py-1 rounded-md bg-primary text-surface text-xs font-medium">
                    Check rates
                  </span>
                </div>
              </div>

              <CheckRow
                label={
                  hasSpecialAd
                    ? 'Special Ad Category enabled'
                    : 'Special Ad Category disabled'
                }
                detail={
                  hasSpecialAd
                    ? 'Targeting is locked to ECOA and Fair Housing compliant parameters.'
                    : 'Credit and housing ads on social platforms require Special Ad Category enabled.'
                }
                pass={hasSpecialAd}
                citation="12 CFR § 1002.4(b)"
              />
            </div>
          );
        })()}

      {/* 5. AFFILIATE PAGE / OWNED WEB */}
      {(asset.channel === 'AFFILIATE_PAGE' ||
        asset.channel === 'OWNED_WEB') &&
        (() => {
          const position =
            cf?.disclosurePosition ??
            (asset.channel === 'OWNED_WEB' ? 'INLINE' : 'NONE');
          const positionGood =
            position === 'ABOVE_FOLD' || position === 'INLINE';
          const hasCloaking = Boolean(version.securityTelemetry?.hasCloaking);
          const readablePosition: Record<string, string> = {
            ABOVE_FOLD: 'Above the fold',
            INLINE: 'Inline',
            FOOTER: 'Footer only',
            HIDDEN: 'Hidden in CSS',
            NONE: 'Missing',
          };

          return (
            <div className="space-y-4">
              <div className="rounded-lg border border-line bg-surface overflow-hidden">
                <div className="px-4 py-2.5 bg-canvas border-b border-line-subtle flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0 text-ink-secondary">
                    <Globe className="h-3.5 w-3.5 text-ink-tertiary shrink-0" />
                    <span className="truncate">
                      {formatDisplayPartnerUrl(
                        cf?.monitoredUrl || asset.metadata?.sourceUrl,
                      ) || 'https://clearpathfinancial.com/products'}
                    </span>
                  </div>
                  <StatusDot
                    tone={
                      hasCloaking
                        ? 'danger'
                        : positionGood
                          ? 'success'
                          : 'warning'
                    }
                    emphasis="semantic"
                    label={readablePosition[position] ?? position}
                  />
                </div>

                <div className="p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-line-subtle">
                    <div>
                      <div className="text-[13px] font-semibold text-ink">
                        {asset.affiliatePartnerName
                          ? `${asset.affiliatePartnerName} · Partner placement`
                          : `ClearPath Web · ${PRODUCT_LABELS[asset.product]}`}
                      </div>
                      <div className="text-xs text-ink-tertiary">
                        Consumer-facing rendered text
                      </div>
                    </div>
                    {asset.affiliatePartnerName && (
                      <span className="px-2.5 py-1 rounded-md bg-primary text-surface text-xs font-medium">
                        Check my rate
                      </span>
                    )}
                  </div>

                  <div className="text-[14px] leading-relaxed text-ink whitespace-pre-wrap break-words tabular-nums">
                    {liveText}
                  </div>
                </div>
              </div>

              {hasCloaking && (
                <div className="rounded-lg border border-danger-border bg-danger-bg p-3.5 flex items-start gap-2.5 text-xs text-danger-text">
                  <ShieldAlert className="h-4 w-4 text-danger shrink-0 mt-0.5" />
                  <p className="leading-relaxed">
                    Hidden CSS fine print (micro font size, display:none, or
                    low-contrast styling) was stripped from consumer view and
                    quarantined safely as plain text.
                  </p>
                </div>
              )}

              <CheckRow
                label={`Disclosure placement: ${readablePosition[position] ?? position}`}
                detail={
                  positionGood && !hasCloaking
                    ? 'Disclosures appear clearly adjacent to credit claims.'
                    : 'Required affiliate or statutory disclosures must appear clearly above or inline with the primary claim.'
                }
                pass={positionGood && !hasCloaking}
                citation="16 CFR Part 255"
              />

              {asset.expiresAt && (
                <div className="px-4 py-2.5 rounded-lg border border-line bg-canvas flex items-center gap-2 text-xs text-ink-secondary">
                  <Clock className="h-3.5 w-3.5 text-ink-tertiary shrink-0" />
                  <span>
                    Offer or approval expiration:{' '}
                    <span className="font-medium text-ink tabular-nums">
                      {formatDateShort(asset.expiresAt)}
                    </span>
                  </span>
                </div>
              )}
            </div>
          );
        })()}
    </div>
  );
}
