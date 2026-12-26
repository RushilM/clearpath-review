'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  CheckCircle2,
  Mail,
  Send,
  Sparkles,
  Tag,
} from 'lucide-react';
import {
  CHANNEL_LABELS,
  CHANNEL_VALUES,
  PRODUCT_LABELS,
  PRODUCT_VALUES,
  SEVERITY_RANK,
  type Channel,
  type Product,
  type Severity,
} from '@/lib/domain/enums';
import type {
  AffiliatePartnerDTO,
  AnalyzeResultDTO,
  AssetMetadata,
  ChannelFields,
} from '@/lib/domain/types';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ChannelBadge,
  FieldLabel,
  Input,
  ProductBadge,
  RiskTierBadge,
  Select,
  SeverityBadge,
  Textarea,
  useToast,
} from '@/components/ui';
import { useWorkspace } from '@/components/shell';

interface ParsedEmailPayload {
  title: string;
  product: Product;
  channel: Channel;
  contentFormat: 'PLAIN_TEXT' | 'HTML' | 'STRUCTURED_AD';
  rawContent: string;
  submitterName: string;
  submitterEmail: string | null;
  affiliatePartnerName: string | null;
  affiliatePartnerSlugHint: string | null;
  targetLaunchDate: string | null;
  emailSubject: string | null;
  emailFrom: string | null;
  emailDate: string | null;
  channelFields: ChannelFields;
  metadata: AssetMetadata;
  confidenceSignals: string[];
  warnings: string[];
}

interface ParseEmailResponse {
  parsed: ParsedEmailPayload;
  analysis: AnalyzeResultDTO;
  matchedPartner?: AffiliatePartnerDTO | null;
}

const SAMPLE_EMAILS: ReadonlyArray<{
  id: string;
  label: string;
  tag: string;
  rawEmail: string;
}> = [
  {
    id: 'affiliate-rate-table',
    label: 'Affiliate Rate Table Email',
    tag: 'RatePulse Partner',
    rawEmail: `From: Jordan Alvarez <jordan.alvarez@ratepulse.example.com>
To: compliance@clearpathfinancial.com
Date: Mon, 12 Oct 2026 10:14:00 -0400
Subject: Fwd: Q4 RatePulse Personal Loan Rate Table Update — Urgent Launch
Partner: RatePulse Financial
Target Launch: 2026-10-20
URL: /mock-affiliates/ratepulse-loans

Hi Compliance team,

Forwarding this over from RatePulse — they want to push our updated Personal Loan comparison row live next Tuesday. Can you please review?

Proposed Copy:
ClearPath Financial Personal Loans — #1 Editor's Choice for Debt Consolidation! Rates starting as low as 5.49% with no hidden fees and instant funding directly to your bank account. Borrow up to $40,000 today!

Thanks,
Jordan Alvarez
Affiliate Partnerships Manager`,
  },
  {
    id: 'mortgage-landing',
    label: 'Mortgage Landing Page Email',
    tag: 'Reg N / Escrow',
    rawEmail: `From: Devon Brooks <devon.brooks@clearpathfinancial.com>
To: compliance@clearpathfinancial.com
Date: Tue, 13 Oct 2026 14:32:00 -0400
Subject: Fwd: Fall 30-Year Fixed Mortgage Prequal Landing Page Copy
Product: Mortgage Prequalification
Channel: Owned Web
Target Launch: 2026-10-25

Hey Compliance,

Please review our fall mortgage landing hero block before creative locks tonight:

Proposed Copy:
Get pre-approved for your 30-year fixed mortgage in minutes! Lock in a 5.75% rate with an estimated monthly payment of $1,896.61/mo on a $325,000 home purchase. Zero credit impact to apply and guaranteed approval for qualified borrowers.

Best,
Devon Brooks
Growth Marketing`,
  },
];

export function ForwardedEmailPanel() {
  const router = useRouter();
  const { toast } = useToast();
  const {
    actorName,
    actorRole,
    markStepDone,
    refreshWorkspaceCounts,
    bumpWorkspaceRevision,
  } = useWorkspace();

  const [rawEmail, setRawEmail] = React.useState('');
  const [parsing, setParsing] = React.useState(false);
  const [creating, setCreating] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<ParseEmailResponse | null>(null);

  // Editable overrides of parsed fields before creating ticket
  const [editTitle, setEditTitle] = React.useState('');
  const [editProduct, setEditProduct] = React.useState<Product>('PERSONAL_LOAN');
  const [editChannel, setEditChannel] = React.useState<Channel>('OWNED_WEB');
  const [editCopy, setEditCopy] = React.useState('');
  const [editLaunchDate, setEditLaunchDate] = React.useState('');

  const runParseEmail = React.useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) {
        setError('Paste a forwarded email thread or load a sample email first.');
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
            errBody.error || `Failed to parse email (HTTP ${res.status})`,
          );
        }

        const data = (await res.json()) as ParseEmailResponse;
        setResult(data);
        setEditTitle(data.parsed.title);
        setEditProduct(data.parsed.product);
        setEditChannel(data.parsed.channel);
        setEditCopy(data.parsed.rawContent);
        setEditLaunchDate(data.parsed.targetLaunchDate ?? '');

        toast({
          title: 'Forwarded email parsed & pre-triaged',
          description: `Extracted ${PRODUCT_LABELS[data.parsed.product]} · ${CHANNEL_LABELS[data.parsed.channel]} (${data.analysis.findings.length} finding${data.analysis.findings.length === 1 ? '' : 's'}).`,
          variant: 'info',
        });
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to parse forwarded email.',
        );
      } finally {
        setParsing(false);
      }
    },
    [toast],
  );

  const handleLoadSample = (sample: (typeof SAMPLE_EMAILS)[number]) => {
    setRawEmail(sample.rawEmail);
    void runParseEmail(sample.rawEmail);
  };

  const handleCreateTicket = async () => {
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
          metadata,
        }),
      });

      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(
          errBody.error || `Could not create ticket (HTTP ${res.status})`,
        );
      }

      const created = (await res.json()) as {
        id?: string;
        assetCode?: string;
        asset?: { id?: string; assetCode?: string };
      };
      const newId = created.asset?.id ?? created.id;
      const newCode = created.asset?.assetCode ?? created.assetCode ?? newId;

      markStepDone('import-export-audit');
      await refreshWorkspaceCounts();
      bumpWorkspaceRevision();

      toast({
        title: `Created pre-triaged ticket ${newCode ?? ''}`,
        description:
          'Forwarded email converted into an immutable, hash-chained review asset.',
        variant: 'success',
      });

      router.push(newId ? `/assets/${encodeURIComponent(newId)}` : '/queue');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to create ticket from email.',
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
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      {/* Left: Raw Email Forward Box */}
      <div className="xl:col-span-6 space-y-4">
        <Card>
          <CardHeader className="py-3">
            <div>
              <CardTitle>
                Simulate Forwarded <span className="font-mono text-xs">compliance@clearpath.com</span> Email
              </CardTitle>
              <p className="text-xs text-[#64748B] mt-0.5">
                Bridges unstructured inbox threads directly into structured,
                risk-tiered compliance tickets without manual copy-paste.
              </p>
            </div>
          </CardHeader>
          <CardContent className="space-y-3.5">
            {/* 2 Sample Presets */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-[#475569]">
                Load sample email:
              </span>
              {SAMPLE_EMAILS.map((sample) => (
                <Button
                  key={sample.id}
                  variant="secondary"
                  size="xs"
                  onClick={() => handleLoadSample(sample)}
                >
                  <Mail className="h-3.5 w-3.5 text-[#2563EB]" />
                  {sample.label}
                  <Badge tone="neutral" size="xs">
                    {sample.tag}
                  </Badge>
                </Button>
              ))}
            </div>

            <div>
              <FieldLabel htmlFor="raw-email-input">
                Raw Email Thread (Headers + Body)
              </FieldLabel>
              <Textarea
                id="raw-email-input"
                value={rawEmail}
                onChange={(e) => setRawEmail(e.target.value)}
                rows={13}
                placeholder={`From: alex@clearpathfinancial.com\nSubject: Fwd: Q4 Promo Draft\nTarget Launch: 2026-11-01\n\nProposed Copy:\n...`}
                className="font-mono text-xs leading-relaxed min-h-[260px]"
              />
            </div>

            {error && (
              <div className="p-3 rounded-md bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C] flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2">
              <Button
                variant="primary"
                size="sm"
                loading={parsing}
                disabled={!rawEmail.trim()}
                onClick={() => void runParseEmail(rawEmail)}
              >
                <Sparkles className="h-3.5 w-3.5" />
                Parse & Pre-Flight Email
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Right: Extracted Structured Ticket + Pre-Flight Preview */}
      <div className="xl:col-span-6 space-y-4">
        {!result ? (
          <Card>
            <CardContent className="py-12 text-center space-y-2">
              <Mail className="h-7 w-7 text-[#94A3B8] mx-auto" />
              <div className="text-[13px] font-semibold text-[#0F172A]">
                No email parsed yet
              </div>
              <p className="text-xs text-[#64748B] max-w-sm mx-auto leading-relaxed">
                Click one of the sample compliance emails on the left or paste a
                raw forwarded thread to extract Product, Channel, Partner,
                Launch Date, and run an instant &lt;50ms compliance pre-check.
              </p>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardHeader className="py-3">
              <div className="space-y-0.5">
                <CardTitle>Extracted Pre-Triaged Ticket Preview</CardTitle>
                <p className="text-xs text-[#64748B]">
                  From{' '}
                  <span className="font-medium text-[#0F172A]">
                    {result.parsed.submitterName}
                  </span>
                  {result.parsed.submitterEmail
                    ? ` <${result.parsed.submitterEmail}>`
                    : ''}
                </p>
              </div>
              <RiskTierBadge tier={result.analysis.riskTier} compact size="sm" />
            </CardHeader>

            <CardContent className="space-y-4">
              {/* Confidence Signals */}
              {result.parsed.confidenceSignals.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {result.parsed.confidenceSignals.map((sig, i) => (
                    <Badge key={i} tone="blue" size="xs">
                      <Tag className="h-2.5 w-2.5" />
                      {sig}
                    </Badge>
                  ))}
                  {result.matchedPartner && (
                    <Badge tone="emerald" size="xs">
                      Linked Partner: {result.matchedPartner.name}
                    </Badge>
                  )}
                </div>
              )}

              {result.parsed.warnings.length > 0 && (
                <div className="p-2.5 rounded-md bg-[#FFFBEB] border border-[#FDE68A] text-xs text-[#B45309] space-y-0.5">
                  {result.parsed.warnings.map((w, i) => (
                    <div key={i}>• {w}</div>
                  ))}
                </div>
              )}

              {/* Editable Extracted Fields */}
              <div className="space-y-3">
                <div>
                  <FieldLabel htmlFor="email-parsed-title">
                    Ticket Title
                  </FieldLabel>
                  <Input
                    id="email-parsed-title"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <FieldLabel htmlFor="email-parsed-product">
                      Product
                    </FieldLabel>
                    <Select
                      id="email-parsed-product"
                      value={editProduct}
                      onChange={(e) =>
                        setEditProduct(e.target.value as Product)
                      }
                    >
                      {PRODUCT_VALUES.map((p) => (
                        <option key={p} value={p}>
                          {PRODUCT_LABELS[p]}
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div>
                    <FieldLabel htmlFor="email-parsed-channel">
                      Channel
                    </FieldLabel>
                    <Select
                      id="email-parsed-channel"
                      value={editChannel}
                      onChange={(e) =>
                        setEditChannel(e.target.value as Channel)
                      }
                    >
                      {CHANNEL_VALUES.map((c) => (
                        <option key={c} value={c}>
                          {CHANNEL_LABELS[c]}
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div>
                    <FieldLabel htmlFor="email-parsed-launch">
                      Target Launch
                    </FieldLabel>
                    <Input
                      id="email-parsed-launch"
                      type="date"
                      value={editLaunchDate}
                      onChange={(e) => setEditLaunchDate(e.target.value)}
                      className="font-mono text-xs"
                    />
                  </div>
                </div>

                <div>
                  <FieldLabel htmlFor="email-parsed-copy">
                    Extracted Ad / Placement Copy
                  </FieldLabel>
                  <Textarea
                    id="email-parsed-copy"
                    value={editCopy}
                    onChange={(e) => setEditCopy(e.target.value)}
                    rows={5}
                    className="text-xs leading-relaxed"
                  />
                </div>
              </div>

              {/* Pre-Flight Summary */}
              <div className="p-3 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <ProductBadge product={editProduct} />
                    <ChannelBadge channel={editChannel} />
                  </div>
                  <div className="font-mono text-xs font-semibold tabular-nums text-[#0F172A]">
                    Risk {result.analysis.riskScore}/100 ·{' '}
                    {sortedFindings.length} finding
                    {sortedFindings.length === 1 ? '' : 's'}
                  </div>
                </div>

                {sortedFindings.length === 0 ? (
                  <div className="flex items-center gap-1.5 text-xs text-[#047857]">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Clean deterministic pass — ready for fast-track triage.
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {sortedFindings.map((f, idx) => (
                      <div
                        key={`${f.ruleId}-${idx}`}
                        className="p-2 rounded bg-white border border-[#E2E8F0] flex items-start justify-between gap-2 text-xs"
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <SeverityBadge severity={f.severity} size="xs" />
                            <span className="font-mono font-semibold text-[#0F172A]">
                              {f.ruleId}
                            </span>
                            <span className="font-medium text-[#0F172A]">
                              {f.title}
                            </span>
                          </div>
                          <div className="font-mono text-[10.5px] text-[#64748B]">
                            {f.statutoryCitation}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end pt-1">
                <Button
                  variant="primary"
                  size="md"
                  loading={creating}
                  onClick={handleCreateTicket}
                >
                  <Send className="h-3.5 w-3.5" />
                  Create Pre-Triaged Ticket
                </Button>
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
