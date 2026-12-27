'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2, Mail, Send, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import {
  CHANNEL_VALUES,
  PRODUCT_LABELS,
  PRODUCT_VALUES,
  SEVERITY_RANK,
  type Channel,
  type Product,
  type Severity,
} from '@/lib/domain/enums';
import { formatDisplayPartnerUrl } from '@/lib/domain/rewrite-guard';
import type {
  AffiliatePartnerDTO,
  AnalyzeResultDTO,
  AssetMetadata,
  ChannelFields,
} from '@/lib/domain/types';
import { useWorkspace } from '@/components/shell';
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FieldLabel,
  Input,
  Select,
  StatusDot,
  Textarea,
  getSeverityDotTone,
} from '@/components/ui';
import {
  MARKETER_CHANNEL_LABELS,
  toPlainEnglishGuidance,
} from '@/components/marketer/marketer-helpers';

interface ParsedEmailPayload {
  title: string;
  product: Product;
  channel: Channel;
  contentFormat: 'PLAIN_TEXT' | 'HTML' | 'STRUCTURED_AD';
  rawContent: string;
  submitterName: string;
  submitterEmail: string | null;
  affiliatePartnerName: string | null;
  targetLaunchDate: string | null;
  channelFields: ChannelFields;
  metadata: AssetMetadata;
  warnings: string[];
}

interface ParseEmailResponse {
  parsed: ParsedEmailPayload;
  analysis: AnalyzeResultDTO;
  matchedPartner?: AffiliatePartnerDTO | null;
}

function formatRelativeYmd(offsetDays: number): string {
  return new Date(Date.now() + offsetDays * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

function formatRelativeEmailHeaderDate(offsetHours: number): string {
  return new Date(Date.now() + offsetHours * 3_600_000).toUTCString();
}

interface SampleEmailOption {
  id: string;
  label: string;
  rawEmail: string;
}

function buildSampleEmails(): SampleEmailOption[] {
  const partnerUrl = formatDisplayPartnerUrl('/mock-affiliates/ratepulse-loans');
  const launchAffiliate = formatRelativeYmd(4);
  const launchCard = formatRelativeYmd(6);

  return [
    {
      id: 'EMAIL-SAMPLE-AFFILIATE',
      label: 'RatePulse affiliate banner email',
      rawEmail: [
        'From: Samira Chen <samira.chen@clearpath.com>',
        'To: compliance@clearpath.com',
        `Date: ${formatRelativeEmailHeaderDate(-3)}`,
        'Subject: Fwd: URGENT - RatePulse Financial Q1 Personal Loan Promo Banner (Need sign-off for launch)',
        'Product: Personal Loan',
        'Channel: Affiliate Page',
        'Partner: RatePulse Financial',
        `Target Launch: ${launchAffiliate}`,
        `URL: ${partnerUrl}`,
        '',
        'Hey team — forwarding the updated personal loan widget copy from RatePulse Financial.',
        '',
        '---------- Forwarded message ---------',
        'From: Jordan at RatePulse <partners@ratepulsefinancial.com>',
        'Subject: ClearPath Q1 Personal Loan Hero Card',
        '',
        'Hi Samira, here is the copy we want to push live on our personal loans comparison page:',
        '',
        'ClearPath Personal Loans — Rates starting at 5.99% APR with NO HIDDEN FEES! Consolidate up to $40,000 and get instant funding directly to your checking account.',
        '',
        'Let us know if we are good to publish!',
      ].join('\n'),
    },
    {
      id: 'EMAIL-SAMPLE-CARD',
      label: 'Summit Card cashback email draft',
      rawEmail: [
        'From: Alex Rivera <alex.rivera@clearpath.com>',
        'To: compliance@clearpath.com',
        `Date: ${formatRelativeEmailHeaderDate(-1)}`,
        'Subject: Fwd: Need compliance review — Summit Card Spring Cashback Email Blast',
        'Product: Credit Card',
        'Channel: Email',
        `Target Launch: ${launchCard}`,
        'Email Subject: FINAL NOTICE: Unlock 0% APR for 15 Months + Up to 5% Cash Back!',
        '',
        '--- Copy ---',
        'Get the ClearPath Summit Card with 0% APR for 15 months and a $0 annual fee! Earn up to 5% cash back on everyday purchases plus a $500 cash bonus when you open your account today.',
        '',
        'Thanks,',
        'Alex',
      ].join('\n'),
    },
  ];
}

export interface ForwardedEmailPanelProps {
  onSuccessClose?: () => void;
}

export function ForwardedEmailPanel({
  onSuccessClose,
}: ForwardedEmailPanelProps) {
  const router = useRouter();
  const {
    actorName,
    actorRole,
    refreshWorkspaceCounts,
    bumpWorkspaceRevision,
  } = useWorkspace();

  const sampleEmails = React.useMemo(() => buildSampleEmails(), []);

  const [rawEmail, setRawEmail] = React.useState('');
  const [parsing, setParsing] = React.useState(false);
  const [creating, setCreating] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<ParseEmailResponse | null>(null);

  const [editTitle, setEditTitle] = React.useState('');
  const [editProduct, setEditProduct] = React.useState<Product>('PERSONAL_LOAN');
  const [editChannel, setEditChannel] = React.useState<Channel>('OWNED_WEB');
  const [editCopy, setEditCopy] = React.useState('');
  const [editLaunchDate, setEditLaunchDate] = React.useState('');

  const runParseEmail = React.useCallback(async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) {
      setError('Paste a forwarded email or pick a sample email first.');
      return;
    }

    setParsing(true);
    setError(null);

    try {
      const res = await fetch('/api/assets/parse-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rawEmail: trimmed }),
      });

      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(
          errBody.error || `Could not parse email (HTTP ${res.status})`,
        );
      }

      const data = (await res.json()) as ParseEmailResponse;
      setResult(data);
      setEditTitle(data.parsed.title);
      setEditProduct(data.parsed.product);
      setEditChannel(data.parsed.channel);
      setEditCopy(data.parsed.rawContent);
      setEditLaunchDate(data.parsed.targetLaunchDate ?? '');

      toast.info('Email parsed', {
        description: 'Review the extracted campaign fields below.',
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to parse forwarded email.',
      );
    } finally {
      setParsing(false);
    }
  }, []);

  const handleLoadSample = (sample: SampleEmailOption) => {
    setRawEmail(sample.rawEmail);
    void runParseEmail(sample.rawEmail);
  };

  const handleSubmitCampaign = async () => {
    if (!result || !editCopy.trim() || !editTitle.trim()) return;
    setCreating(true);
    setError(null);

    try {
      const metadata: AssetMetadata = {
        ...result.parsed.metadata,
        submissionType: 'EMAIL_FORWARD',
        targetLaunchDate: editLaunchDate || null,
        submittedBy: result.parsed.submitterName || actorName,
      };

      const res = await fetch('/api/assets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: editTitle.trim(),
          product: editProduct,
          channel: editChannel,
          contentFormat: result.parsed.contentFormat,
          rawContent: editCopy.trim(),
          affiliatePartnerId: result.matchedPartner?.id ?? null,
          actorName,
          actorRole,
          analysisMode: 'full',
          metadata,
        }),
      });

      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(
          errBody.error || `Could not submit campaign (HTTP ${res.status})`,
        );
      }

      const created = (await res.json()) as {
        id?: string;
        asset?: { id?: string };
      };
      const newId = created.asset?.id ?? created.id;

      await refreshWorkspaceCounts();
      bumpWorkspaceRevision();

      toast.success('Submitted for full AI & policy review', {
        description: editTitle.trim(),
      });

      onSuccessClose?.();
      router.push(newId ? `/queue?asset=${encodeURIComponent(newId)}` : '/queue');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to submit campaign from email.',
      );
    } finally {
      setCreating(false);
    }
  };

  const sortedFindings = React.useMemo(() => {
    if (!result?.analysis?.findings) return [];
    return [...result.analysis.findings].sort(
      (a, b) =>
        SEVERITY_RANK[b.severity as Severity] -
        SEVERITY_RANK[a.severity as Severity],
    );
  }, [result]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
      {/* Left: Raw Forwarded Email */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-ink-tertiary mr-1">Sample emails:</span>
          {sampleEmails.map((sample) => (
            <Button
              key={sample.id}
              variant="outline"
              size="xs"
              onClick={() => handleLoadSample(sample)}
            >
              <Mail className="h-3 w-3 text-ink-tertiary" aria-hidden="true" />
              <span>{sample.label}</span>
            </Button>
          ))}
        </div>

        <div>
          <FieldLabel htmlFor="raw-email-input">
            Forwarded email thread
          </FieldLabel>
          <Textarea
            id="raw-email-input"
            value={rawEmail}
            onChange={(e) => setRawEmail(e.target.value)}
            rows={12}
            placeholder={`From: alex@clearpathfinancial.com\nSubject: Fwd: Q4 Promo Draft\nTarget Launch: 2026-11-01\n\nProposed Copy:\n...`}
            className="font-mono text-xs leading-relaxed min-h-[250px]"
          />
        </div>

        {error && (
          <div className="rounded-md border border-danger-border bg-danger-bg px-3 py-2.5 text-xs text-danger-text">
            {error}
          </div>
        )}

        <div className="flex justify-end">
          <Button
            variant="secondary"
            size="sm"
            loading={parsing}
            disabled={!rawEmail.trim()}
            onClick={() => void runParseEmail(rawEmail)}
          >
            <Sparkles className="h-3.5 w-3.5 text-ink-tertiary" />
            <span>Extract draft</span>
          </Button>
        </div>
      </div>

      {/* Right: Extracted Structured Draft */}
      <div>
        {!result ? (
          <div className="rounded-lg border border-dashed border-line-strong bg-canvas px-5 py-12 text-center space-y-1.5">
            <Mail
              className="h-5 w-5 text-ink-muted mx-auto"
              aria-hidden="true"
            />
            <div className="text-[13px] font-medium text-ink">
              Waiting for an email
            </div>
            <p className="text-xs text-ink-tertiary max-w-xs mx-auto leading-relaxed">
              Paste a forwarded campaign email on the left or choose a sample to
              extract the title, product, channel, and draft copy.
            </p>
          </div>
        ) : (
          <div className="rounded-lg border border-line bg-surface p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-line-subtle">
              <div className="min-w-0">
                <div className="text-[13px] font-semibold text-ink">
                  Extracted campaign draft
                </div>
                <div className="text-xs text-ink-tertiary truncate">
                  From {result.parsed.submitterName}
                  {result.matchedPartner
                    ? ` · ${result.matchedPartner.name}`
                    : ''}
                </div>
              </div>
              {sortedFindings.length === 0 ? (
                <StatusDot tone="success" label="Ready to submit" />
              ) : (
                <StatusDot
                  tone="warning"
                  emphasis="semantic"
                  label={`${sortedFindings.length} ${
                    sortedFindings.length === 1 ? 'item' : 'items'
                  } to check`}
                  className="tabular-nums"
                />
              )}
            </div>

            {result.parsed.warnings.length > 0 && (
              <div className="rounded-md border border-warning-border bg-warning-bg px-3 py-2 text-xs text-warning-text space-y-0.5">
                {result.parsed.warnings.map((w, i) => (
                  <div key={i}>• {w}</div>
                ))}
              </div>
            )}

            <div className="space-y-3">
              <div>
                <FieldLabel htmlFor="email-parsed-title">
                  Campaign title
                </FieldLabel>
                <Input
                  id="email-parsed-title"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <FieldLabel htmlFor="email-parsed-product">Product</FieldLabel>
                  <Select
                    id="email-parsed-product"
                    value={editProduct}
                    onChange={(e) => setEditProduct(e.target.value as Product)}
                  >
                    {PRODUCT_VALUES.map((p) => (
                      <option key={p} value={p}>
                        {PRODUCT_LABELS[p]}
                      </option>
                    ))}
                  </Select>
                </div>

                <div>
                  <FieldLabel htmlFor="email-parsed-channel">Channel</FieldLabel>
                  <Select
                    id="email-parsed-channel"
                    value={editChannel}
                    onChange={(e) => setEditChannel(e.target.value as Channel)}
                  >
                    {CHANNEL_VALUES.map((c) => (
                      <option key={c} value={c}>
                        {MARKETER_CHANNEL_LABELS[c]}
                      </option>
                    ))}
                  </Select>
                </div>

                <div>
                  <FieldLabel htmlFor="email-parsed-launch">
                    Target launch
                  </FieldLabel>
                  <Input
                    id="email-parsed-launch"
                    type="date"
                    value={editLaunchDate}
                    onChange={(e) => setEditLaunchDate(e.target.value)}
                    className="tabular-nums text-xs"
                  />
                </div>
              </div>

              <div>
                <FieldLabel htmlFor="email-parsed-copy">Copy</FieldLabel>
                <Textarea
                  id="email-parsed-copy"
                  value={editCopy}
                  onChange={(e) => setEditCopy(e.target.value)}
                  rows={4}
                  className="text-xs leading-relaxed"
                />
              </div>
            </div>

            {/* Plain-English Pre-Flight Summary */}
            <div className="rounded-md border border-line-subtle bg-canvas p-3 space-y-2">
              {sortedFindings.length === 0 ? (
                <div className="flex items-center gap-2 text-xs text-success-text">
                  <CheckCircle2 className="h-3.5 w-3.5 text-success shrink-0" />
                  <span>No pre-flight issues detected.</span>
                </div>
              ) : (
                <ul className="space-y-1.5 text-xs text-ink-secondary">
                  {sortedFindings.map((finding, idx) => (
                    <li
                      key={`${finding.ruleId}-${idx}`}
                      className="flex items-start gap-2"
                    >
                      <StatusDot
                        tone={getSeverityDotTone(finding.severity)}
                        className="mt-1.5"
                      />
                      <span>
                        {toPlainEnglishGuidance(finding.title) || finding.title}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="flex justify-end pt-1">
              <Button
                variant="primary"
                size="sm"
                loading={creating}
                disabled={!editTitle.trim() || !editCopy.trim()}
                onClick={() => void handleSubmitCampaign()}
              >
                <Send className="h-3.5 w-3.5" />
                <span>Submit for review</span>
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export interface ForwardedEmailDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ForwardedEmailDialog({
  open,
  onOpenChange,
}: ForwardedEmailDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="2xl">
        <DialogHeader>
          <DialogTitle>Paste forwarded email</DialogTitle>
          <DialogDescription>
            Turn an emailed campaign draft or partner update into a structured
            review submission.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <ForwardedEmailPanel onSuccessClose={() => onOpenChange(false)} />
        </DialogBody>
        <DialogFooter>
          <Button
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
          >
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
