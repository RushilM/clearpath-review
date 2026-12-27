import { Channel, Product } from '@/lib/domain/enums';
import type { AssetMetadata, ChannelFields } from '@/lib/domain/types';

export type SocialPlatform = 'META' | 'TIKTOK' | 'LINKEDIN' | 'X' | 'OTHER';

export interface ChannelDraftState {
  headline: string;
  description: string;
  displayUrl: string;
  emailSubject: string;
  hasPhysicalAddress: boolean;
  hasUnsubscribeLink: boolean;
  smsSendHour: number;
  specialAdCategory: boolean;
  socialPlatform: SocialPlatform;
  monitoredUrl: string;
}

export const INITIAL_CHANNEL_DRAFT: ChannelDraftState = {
  headline: '',
  description: '',
  displayUrl: 'clearpathfinancial.com/personal-loans',
  emailSubject: '',
  hasPhysicalAddress: true,
  hasUnsubscribeLink: true,
  smsSendHour: 14,
  specialAdCategory: true,
  socialPlatform: 'META',
  monitoredUrl: '',
};

export interface SamplePreset {
  id: string;
  label: string;
  description: string;
  title: string;
  product: Product;
  channel: Channel;
  rawContent: string;
  channelFields: ChannelFields;
}

export const SAMPLE_PRESETS: readonly SamplePreset[] = [
  {
    id: 'personal-loan-search',
    label: 'Personal Loan search ad',
    description: 'Clean fixed-APR paid search copy',
    title: 'Personal Loan Fixed APR Search Ad',
    product: Product.PERSONAL_LOAN,
    channel: Channel.PAID_SEARCH,
    rawContent:
      'ClearPath Personal Loans | Fixed rates 7.49%–24.99% APR. Check your rate online with a soft credit pull.',
    channelFields: {
      headline: 'ClearPath Personal Loans',
      description:
        'Fixed rates 7.49%–24.99% APR. Check your rate online with a soft credit pull.',
      displayUrl: 'clearpathfinancial.com/personal-loans',
    },
  },
  {
    id: 'credit-card-email',
    label: 'Credit Card intro offer email',
    description: '0% promotional offer email draft',
    title: 'Summit Rewards Card 0% Promo Offer',
    product: Product.CREDIT_CARD,
    channel: Channel.EMAIL,
    rawContent:
      'Enjoy 0% APR for 15 months on purchases with the ClearPath Summit Card and $0 annual fee! Earn up to 5% cash back on everyday spending. Apply now for instant approval.',
    channelFields: {
      subject: '0% APR for 15 Months — ClearPath Summit Card',
      hasPhysicalAddress: false,
      hasUnsubscribeLink: true,
    },
  },
  {
    id: 'mortgage-landing',
    label: 'Mortgage landing page draft',
    description: '30-year fixed mortgage hero copy',
    title: 'Spring Homebuyer 30-Year Mortgage Landing Page',
    product: Product.MORTGAGE_PREQUAL,
    channel: Channel.OWNED_WEB,
    rawContent:
      'Get pre-approved for your dream home today! Lock in a 5.75% rate with monthly payments of just $1,896.61/mo on a $325,000 home loan. Guaranteed approval for W-2 suburban professionals — zero credit impact to apply!',
    channelFields: {
      disclosurePosition: 'NONE',
    },
  },
];

export function buildChannelFieldsPayload(
  channel: Channel,
  draft: ChannelDraftState,
): ChannelFields {
  switch (channel) {
    case Channel.PAID_SEARCH:
      return {
        headline: draft.headline,
        description: draft.description,
        displayUrl: draft.displayUrl,
      };
    case Channel.EMAIL:
      return {
        subject: draft.emailSubject,
        hasPhysicalAddress: draft.hasPhysicalAddress,
        hasUnsubscribeLink: draft.hasUnsubscribeLink,
      };
    case Channel.SMS:
      return {
        sendHourLocal: draft.smsSendHour,
        sendTimeLocal: `${String(draft.smsSendHour).padStart(2, '0')}:00`,
      };
    case Channel.PAID_SOCIAL:
      return {
        specialAdCategory: draft.specialAdCategory,
        platform: draft.socialPlatform,
      };
    case Channel.AFFILIATE_PAGE:
      return { monitoredUrl: draft.monitoredUrl || undefined };
    default:
      return {};
  }
}

export function hydrateChannelDraftFromAsset(
  channel: Channel,
  rawContent: string,
  metadata?: AssetMetadata | null,
): ChannelDraftState {
  const cf = metadata?.channelFields;
  let headline = cf?.headline ?? '';
  let description = cf?.description ?? '';

  if (channel === Channel.PAID_SEARCH && !headline && !description && rawContent) {
    const parts = rawContent.split('|');
    if (parts.length >= 2) {
      headline = (parts[0] ?? '').trim();
      description = parts.slice(1).join('|').trim();
    } else {
      description = rawContent.trim();
    }
  }

  return {
    headline,
    description,
    displayUrl: cf?.displayUrl ?? INITIAL_CHANNEL_DRAFT.displayUrl,
    emailSubject: cf?.subject ?? '',
    hasPhysicalAddress: cf?.hasPhysicalAddress ?? true,
    hasUnsubscribeLink: cf?.hasUnsubscribeLink ?? true,
    smsSendHour:
      typeof cf?.sendHourLocal === 'number'
        ? cf.sendHourLocal
        : INITIAL_CHANNEL_DRAFT.smsSendHour,
    specialAdCategory: cf?.specialAdCategory ?? true,
    socialPlatform: cf?.platform ?? 'META',
    monitoredUrl: cf?.monitoredUrl ?? metadata?.sourceUrl ?? '',
  };
}
