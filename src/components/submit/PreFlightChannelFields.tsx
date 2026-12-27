'use client';

import * as React from 'react';
import { Channel } from '@/lib/domain/enums';
import type { AffiliatePartnerDTO } from '@/lib/domain/types';
import { cn } from '@/lib/utils';
import {
  FieldLabel,
  Input,
  Select,
  StatusDot,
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
  partners?: AffiliatePartnerDTO[];
  affiliatePartnerId?: string;
  onAffiliatePartnerChange?: (partnerId: string) => void;
}

export function PreFlightChannelFields({
  channel,
  draft,
  onPatch,
  partners = [],
  affiliatePartnerId = '',
  onAffiliatePartnerChange,
}: PreFlightChannelFieldsProps) {
  if (channel === Channel.PAID_SEARCH) {
    return (
      <div className="rounded-lg border border-line bg-canvas p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-ink">
            Paid search copy
          </span>
          <span className="text-xs text-ink-tertiary tabular-nums">
            Headline up to 30 chars · Description up to 90 chars
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <FieldLabel htmlFor="search-headline" className="mb-0">
                Headline
              </FieldLabel>
              <span
                className={cn(
                  'text-xs tabular-nums font-medium',
                  draft.headline.length > 30
                    ? 'text-danger-text'
                    : 'text-ink-tertiary',
                )}
              >
                {draft.headline.length}/30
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
          <div className="flex items-center justify-between mb-1.5">
            <FieldLabel htmlFor="search-desc" className="mb-0">
              Description
            </FieldLabel>
            <span
              className={cn(
                'text-xs tabular-nums font-medium',
                draft.description.length > 90
                  ? 'text-danger-text'
                  : 'text-ink-tertiary',
              )}
            >
              {draft.description.length}/90
            </span>
          </div>
          <Textarea
            id="search-desc"
            rows={2}
            value={draft.description}
            onChange={(e) => onPatch({ description: e.target.value })}
            error={draft.description.length > 90}
            placeholder="Fixed rates 7.49%–24.99% APR. Check your rate online with a soft credit pull."
            className="min-h-[68px]"
          />
        </div>
      </div>
    );
  }

  if (channel === Channel.EMAIL) {
    return (
      <div className="rounded-lg border border-line bg-canvas p-4 space-y-3">
        <div>
          <FieldLabel htmlFor="email-subject">Subject line</FieldLabel>
          <Input
            id="email-subject"
            value={draft.emailSubject}
            onChange={(e) => onPatch({ emailSubject: e.target.value })}
            placeholder="Write a clear, accurate email subject line"
          />
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-0.5">
          <Switch
            checked={draft.hasPhysicalAddress}
            onCheckedChange={(v) => onPatch({ hasPhysicalAddress: v })}
            tone="emerald"
            size="sm"
            label="Includes ClearPath mailing address"
          />
          <Switch
            checked={draft.hasUnsubscribeLink}
            onCheckedChange={(v) => onPatch({ hasUnsubscribeLink: v })}
            tone="emerald"
            size="sm"
            label="Includes 1-click unsubscribe link"
          />
        </div>
      </div>
    );
  }

  if (channel === Channel.SMS) {
    const isQuietHours = draft.smsSendHour < 8 || draft.smsSendHour >= 21;
    return (
      <div className="rounded-lg border border-line bg-canvas p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-ink">
            SMS delivery window
          </span>
          <StatusDot
            tone={isQuietHours ? 'danger' : 'success'}
            emphasis={isQuietHours ? 'semantic' : 'default'}
            label={
              isQuietHours
                ? 'Quiet hours (9 PM–8 AM)'
                : 'Permitted delivery window'
            }
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
          <div>
            <FieldLabel htmlFor="sms-hour">
              Recipient local send hour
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
                    ? '12:00 AM (Quiet hours)'
                    : hr < 8
                      ? `${hr}:00 AM (Quiet hours)`
                      : hr < 12
                        ? `${hr}:00 AM`
                        : hr === 12
                          ? '12:00 PM'
                          : hr < 21
                            ? `${hr - 12}:00 PM`
                            : `${hr - 12}:00 PM (Quiet hours)`;
                return (
                  <option key={hr} value={hr}>
                    {String(hr).padStart(2, '0')}:00 — {label12}
                  </option>
                );
              })}
            </Select>
          </div>
          <p className="text-xs text-ink-tertiary leading-relaxed">
            Schedule messages between 8:00 AM and 9:00 PM local time and include
            a clear <span className="font-medium text-ink">Reply STOP</span>{' '}
            opt-out.
          </p>
        </div>
      </div>
    );
  }

  if (channel === Channel.PAID_SOCIAL) {
    return (
      <div className="rounded-lg border border-line bg-canvas p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-0.5">
          <div className="text-xs font-medium text-ink">
            Social ad settings
          </div>
          <p className="text-xs text-ink-tertiary">
            Credit and housing ads require Special Ad Category targeting to be
            enabled.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Select
            aria-label="Social platform"
            value={draft.socialPlatform}
            onChange={(e) =>
              onPatch({ socialPlatform: e.target.value as SocialPlatform })
            }
            className="w-32 h-8 text-xs"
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
            size="sm"
            label="Special Ad Category"
          />
        </div>
      </div>
    );
  }

  if (channel === Channel.AFFILIATE_PAGE) {
    return (
      <div className="rounded-lg border border-line bg-canvas p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
        {partners.length > 0 && onAffiliatePartnerChange && (
          <div>
            <FieldLabel htmlFor="affiliate-partner">Partner</FieldLabel>
            <Select
              id="affiliate-partner"
              value={affiliatePartnerId}
              onChange={(e) => onAffiliatePartnerChange(e.target.value)}
            >
              <option value="">Select partner...</option>
              {partners.map((partner) => (
                <option key={partner.id} value={partner.id}>
                  {partner.name} ({partner.domain})
                </option>
              ))}
            </Select>
          </div>
        )}

        <div>
          <FieldLabel htmlFor="affiliate-url">
            Partner page URL (optional)
          </FieldLabel>
          <Input
            id="affiliate-url"
            value={draft.monitoredUrl}
            onChange={(e) => onPatch({ monitoredUrl: e.target.value })}
            placeholder="https://partner.example.com/rates"
          />
        </div>
      </div>
    );
  }

  return null;
}
