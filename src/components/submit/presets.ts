import { Channel, Product } from '@/lib/domain/enums';
import type { ChannelFields } from '@/lib/domain/types';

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
  headline: 'ClearPath Personal Loans',
  description:
    'Fixed rates 7.49%–24.99% APR. Check your rate online with a soft credit pull.',
  displayUrl: 'clearpathfinancial.com/personal-loans',
  emailSubject: 'Check your fixed personal loan rate in 2 minutes',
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
  badge: string;
  badgeTone: 'rose' | 'emerald' | 'amber';
  title: string;
  product: Product;
  channel: Channel;
  sourceType: 'INTERNAL' | 'AFFILIATE';
  rawContent: string;
  channelFields: ChannelFields;
}

export const SAMPLE_PRESETS: readonly SamplePreset[] = [
  {
    id: 'bad-mortgage',
    label: 'Bad Mortgage Ad',
    badge: 'Tier 2 Trigger',
    badgeTone: 'rose',
    title: 'Spring Homebuyer 30-Yr Mortgage Landing Banner',
    product: Product.MORTGAGE_PREQUAL,
    channel: Channel.OWNED_WEB,
    sourceType: 'INTERNAL',
    rawContent:
      'Get pre-approved for your dream home today! Lock in a 5.75% rate with monthly payments of just $1,896.61/mo on a $325,000 home loan. Guaranteed approval for W-2 suburban professionals — zero credit impact to apply!',
    channelFields: { disclosurePosition: 'NONE' },
  },
  {
    id: 'clean-personal-loan',
    label: 'Clean Personal Loan Ad',
    badge: 'Tier 0 Pass',
    badgeTone: 'emerald',
    title: 'Personal Loan Fixed APR Search Ad (Clean)',
    product: Product.PERSONAL_LOAN,
    channel: Channel.PAID_SEARCH,
    sourceType: 'INTERNAL',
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
    id: 'cc-intro-apr',
    label: 'Credit Card Intro APR',
    badge: 'Reg Z Open-End',
    badgeTone: 'amber',
    title: 'Summit Rewards Card 0% Promo Offer',
    product: Product.CREDIT_CARD,
    channel: Channel.EMAIL,
    sourceType: 'INTERNAL',
    rawContent:
      'Enjoy 0% APR for 15 months on purchases with the ClearPath Summit Card and $0 annual fee! Earn up to 5% cash back on everyday spending. Apply now for instant approval.',
    channelFields: {
      subject: '0% APR for 15 Months — ClearPath Summit Card',
      hasPhysicalAddress: false,
      hasUnsubscribeLink: true,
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
