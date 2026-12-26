'use client';

import * as React from 'react';
import { Channel } from '@/lib/domain/enums';
import { cn } from '@/lib/utils';
import {
  Badge,
  FieldLabel,
  Input,
  Select,
  Switch,
  Textarea,
} from '@/components/ui';
import type {
  ChannelDraftState,
  SocialPlatform,
} from '@/components/submit/presets';

export interface PreFlightChannelFieldsProps {
  channel: Channel;
  draft: ChannelDraftState;
  onPatch: (patch: Partial<ChannelDraftState>) => void;
}

export function PreFlightChannelFields({
  channel,
  draft,
  onPatch,
}: PreFlightChannelFieldsProps) {
  if (channel === Channel.PAID_SEARCH) {
    return (
      <div className="p-3 rounded-md bg-[#F8FAFC] border border-[#E2E8F0] space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-[#0F172A]">
            Paid Search Ad Constraints (Google / Bing)
          </span>
          <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
            Headline ≤30c · Desc ≤90c
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <div className="flex items-center justify-between mb-1">
              <FieldLabel htmlFor="search-headline" className="mb-0">
                Headline
              </FieldLabel>
              <span
                className={cn(
                  'font-mono text-[11px] tabular-nums font-medium',
                  draft.headline.length > 30
                    ? 'text-[#DC2626]'
                    : 'text-[#059669]',
                )}
              >
                {draft.headline.length}/30c
              </span>
            </div>
            <Input
              id="search-headline"
              value={draft.headline}
              onChange={(e) => onPatch({ headline: e.target.value })}
              error={draft.headline.length > 30}
              placeholder="ClearPath Personal Loans"
            />
          </div>
          <div>
            <FieldLabel htmlFor="search-url">Display URL</FieldLabel>
            <Input
              id="search-url"
              value={draft.displayUrl}
              onChange={(e) => onPatch({ displayUrl: e.target.value })}
              placeholder="clearpathfinancial.com/personal-loans"
            />
          </div>
        </div>
        <div>
          <div className="flex items-center justify-between mb-1">
            <FieldLabel htmlFor="search-desc" className="mb-0">
              Description Line
            </FieldLabel>
            <span
              className={cn(
                'font-mono text-[11px] tabular-nums font-medium',
                draft.description.length > 90
                  ? 'text-[#DC2626]'
                  : 'text-[#059669]',
              )}
            >
              {draft.description.length}/90c
            </span>
          </div>
          <Textarea
            id="search-desc"
            rows={2}
            value={draft.description}
            onChange={(e) => onPatch({ description: e.target.value })}
            error={draft.description.length > 90}
            className="min-h-[60px]"
          />
        </div>
      </div>
    );
  }

  if (channel === Channel.EMAIL) {
    return (
      <div className="p-3 rounded-md bg-[#F8FAFC] border border-[#E2E8F0] space-y-2.5">
        <span className="text-xs font-semibold text-[#0F172A] block">
          CAN-SPAM Email Controls (15 U.S.C. § 7704)
        </span>
        <div>
          <FieldLabel htmlFor="email-subject">Subject Line</FieldLabel>
          <Input
            id="email-subject"
            value={draft.emailSubject}
            onChange={(e) => onPatch({ emailSubject: e.target.value })}
            placeholder="Subject line checked for deceptive urgency (e.g. FINAL NOTICE)"
          />
        </div>
        <div className="flex flex-wrap items-center gap-5 pt-1">
          <Switch
            checked={draft.hasPhysicalAddress}
            onCheckedChange={(v) => onPatch({ hasPhysicalAddress: v })}
            tone="emerald"
            size="sm"
            label="Includes valid ClearPath postal address"
          />
          <Switch
            checked={draft.hasUnsubscribeLink}
            onCheckedChange={(v) => onPatch({ hasUnsubscribeLink: v })}
            tone="emerald"
            size="sm"
            label="Includes 1-click opt-out / unsubscribe"
          />
        </div>
      </div>
    );
  }

  if (channel === Channel.SMS) {
    const isQuietHours = draft.smsSendHour < 8 || draft.smsSendHour >= 21;
    return (
      <div className="p-3 rounded-md bg-[#F8FAFC] border border-[#E2E8F0] space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-[#0F172A]">
            TCPA &amp; FCC 26-67 SMS Controls (47 CFR § 64.1200)
          </span>
          <Badge tone={isQuietHours ? 'rose' : 'emerald'} size="xs">
            {isQuietHours
              ? 'Quiet Hours Violation (<8am / ≥9pm)'
              : 'Permitted Send Window'}
          </Badge>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
          <div>
            <FieldLabel htmlFor="sms-hour">
              Scheduled Recipient Local Hour (0–23)
            </FieldLabel>
            <Select
              id="sms-hour"
              value={String(draft.smsSendHour)}
              onChange={(e) =>
                onPatch({ smsSendHour: Number(e.target.value) })
              }
            >
              {Array.from({ length: 24 }, (_, hr) => {
                const label12 =
                  hr === 0
                    ? '12:00 AM (Quiet)'
                    : hr < 8
                      ? `${hr}:00 AM (Quiet)`
                      : hr < 12
                        ? `${hr}:00 AM`
                        : hr === 12
                          ? '12:00 PM'
                          : hr < 21
                            ? `${hr - 12}:00 PM`
                            : `${hr - 12}:00 PM (Quiet)`;
                return (
                  <option key={hr} value={hr}>
                    {String(hr).padStart(2, '0')}:00 — {label12}
                  </option>
                );
              })}
            </Select>
          </div>
          <div className="text-xs text-[#64748B] leading-relaxed">
            Under FCC 26-67 (eff. Nov 2026), commercial SMS must include clear{' '}
            <span className="font-mono text-[#0F172A]">Reply STOP</span> opt-out
            and avoid recipient quiet hours (9 PM–8 AM).
          </div>
        </div>
      </div>
    );
  }

  if (channel === Channel.PAID_SOCIAL) {
    return (
      <div className="p-3 rounded-md bg-[#F8FAFC] border border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="text-xs font-semibold text-[#0F172A]">
            ECOA / Fair Housing Paid Social Guardrail
          </div>
          <p className="text-[11.5px] text-[#64748B]">
            Credit and housing ads require Special Ad Category targeting
            restrictions (12 CFR § 1002.4(b) &amp; Fair Housing Act).
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Select
            aria-label="Social platform"
            value={draft.socialPlatform}
            onChange={(e) =>
              onPatch({ socialPlatform: e.target.value as SocialPlatform })
            }
            className="w-28 h-8 text-xs"
          >
            <option value="META">Meta Ads</option>
            <option value="TIKTOK">TikTok</option>
            <option value="LINKEDIN">LinkedIn</option>
            <option value="X">X</option>
            <option value="OTHER">Other</option>
          </Select>
          <Switch
            checked={draft.specialAdCategory}
            onCheckedChange={(v) => onPatch({ specialAdCategory: v })}
            tone="emerald"
            label="Special Ad Category"
          />
        </div>
      </div>
    );
  }

  if (channel === Channel.AFFILIATE_PAGE) {
    return (
      <div className="p-3 rounded-md bg-[#F8FAFC] border border-[#E2E8F0]">
        <FieldLabel htmlFor="affiliate-url">
          Live Monitored Placement URL (Optional)
        </FieldLabel>
        <Input
          id="affiliate-url"
          value={draft.monitoredUrl}
          onChange={(e) => onPatch({ monitoredUrl: e.target.value })}
          placeholder="/mock-affiliates/creditwisely-loans or https://partner.example.com/rates"
          className="font-mono text-xs"
        />
      </div>
    );
  }

  return null;
}
