'use client';

import * as React from 'react';
import { Plus, Search, ShieldCheck } from 'lucide-react';
import {
  CHANNEL_LABELS,
  CHANNEL_VALUES,
  PRODUCT_LABELS,
  PRODUCT_VALUES,
  RULE_DOMAIN_LABELS,
  RULE_DOMAIN_VALUES,
  SEVERITY_LABELS,
  SEVERITY_VALUES,
  type Channel,
  type Product,
  type RuleDomain,
  type Severity,
} from '@/lib/domain/enums';
import type { RuleDTO } from '@/lib/domain/types';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ChannelBadge,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FieldLabel,
  Input,
  ProductBadge,
  Select,
  SeverityBadge,
  Switch,
  Textarea,
  useToast,
} from '@/components/ui';
import { useWorkspace } from '@/components/shell';

interface RulebookTableProps {
  rules: RuleDTO[];
  loading: boolean;
  canEdit: boolean;
  onRulesChanged: () => Promise<void>;
}

export function RulebookTable({
  rules,
  loading,
  canEdit,
  onRulesChanged,
}: RulebookTableProps) {
  const { toast } = useToast();
  const { actorName, actorRole } = useWorkspace();

  const [search, setSearch] = React.useState('');
  const [domainFilter, setDomainFilter] = React.useState<string>('ALL');
  const [statusFilter, setStatusFilter] = React.useState<
    'ALL' | 'ACTIVE' | 'DISABLED' | 'CUSTOM'
  >('ALL');
  const [mutatingRuleId, setMutatingRuleId] = React.useState<string | null>(
    null,
  );

  // Add Custom Rule Dialog State
  const [addOpen, setAddOpen] = React.useState(false);
  const [savingCustom, setSavingCustom] = React.useState(false);
  const [customName, setCustomName] = React.useState('');
  const [customProduct, setCustomProduct] = React.useState<Product | 'ALL'>(
    'ALL',
  );
  const [customChannel, setCustomChannel] = React.useState<Channel | 'ALL'>(
    'ALL',
  );
  const [customSeverity, setCustomSeverity] = React.useState<Severity>('HIGH');
  const [customCitation, setCustomCitation] = React.useState(
    'ClearPath Internal Brand & Marketing Policy § 4.2',
  );
  const [customPattern, setCustomPattern] = React.useState('');
  const [customIsRegex, setCustomIsRegex] = React.useState(false);
  const [customDescription, setCustomDescription] = React.useState('');
  const [customSuggestedFix, setCustomSuggestedFix] = React.useState('');

  const filteredRules = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return rules.filter((rule) => {
      if (domainFilter !== 'ALL' && rule.domain !== domainFilter) return false;
      if (statusFilter === 'ACTIVE' && !rule.isActive) return false;
      if (statusFilter === 'DISABLED' && rule.isActive) return false;
      if (statusFilter === 'CUSTOM' && rule.isSystem) return false;
      if (!q) return true;
      return (
        rule.id.toLowerCase().includes(q) ||
        rule.name.toLowerCase().includes(q) ||
        rule.statutoryCitation.toLowerCase().includes(q) ||
        rule.description.toLowerCase().includes(q)
      );
    });
  }, [rules, search, domainFilter, statusFilter]);

  const patchRule = async (
    rule: RuleDTO,
    patch: { isActive?: boolean; severity?: Severity },
  ) => {
    setMutatingRuleId(rule.id);
    try {
      const res = await fetch(
        `/api/policy/rules/${encodeURIComponent(rule.id)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...patch,
            actorName,
            actorRole,
          }),
        },
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || `HTTP ${res.status}`);
      }
      await onRulesChanged();
      toast({
        title: `Updated ${rule.id}`,
        description:
          patch.isActive !== undefined
            ? `Rule ${patch.isActive ? 'enabled' : 'disabled'} immediately for all live scans.`
            : `Severity changed to ${patch.severity}.`,
        variant: 'success',
        durationMs: 2500,
      });
    } catch (err) {
      toast({
        title: `Failed to update ${rule.id}`,
        description:
          err instanceof Error ? err.message : 'Unable to save rule change.',
        variant: 'error',
      });
    } finally {
      setMutatingRuleId(null);
    }
  };

  const handleCreateCustomRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customName.trim() || !customPattern.trim() || !customCitation.trim()) {
      toast({
        title: 'Missing required fields',
        description: 'Name, Statutory/Policy Citation, and Match Phrase/Regex are required.',
        variant: 'warning',
      });
      return;
    }

    if (customIsRegex) {
      try {
        new RegExp(customPattern.trim(), 'i');
      } catch {
        toast({
          title: 'Invalid regular expression',
          description: 'Check your regex syntax or toggle Regex mode off for exact phrase matching.',
          variant: 'error',
        });
        return;
      }
    }

    setSavingCustom(true);
    try {
      const res = await fetch('/api/policy/rules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: customName.trim(),
          domain: 'CUSTOM' satisfies RuleDomain,
          products: [customProduct],
          channels: [customChannel],
          severity: customSeverity,
          statutoryCitation: customCitation.trim(),
          description:
            customDescription.trim() ||
            `Flags marketing copy matching "${customPattern.trim()}".`,
          matchPattern: customPattern.trim(),
          isRegex: customIsRegex,
          detectorConfig: {
            pattern: customPattern.trim(),
            isRegex: customIsRegex,
            caseSensitive: false,
          },
          suggestedFixTemplate: customSuggestedFix.trim() || null,
          actorName,
          actorRole,
        }),
      });

      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || `HTTP ${res.status}`);
      }

      setAddOpen(false);
      setCustomName('');
      setCustomPattern('');
      setCustomDescription('');
      setCustomSuggestedFix('');
      await onRulesChanged();

      toast({
        title: 'Custom ClearPath rule created',
        description:
          'Rule is active immediately across Pre-Flight, Queue, and Affiliate scans.',
        variant: 'success',
      });
    } catch (err) {
      toast({
        title: 'Could not create custom rule',
        description:
          err instanceof Error ? err.message : 'Failed to save rule.',
        variant: 'error',
      });
    } finally {
      setSavingCustom(false);
    }
  };

  return (
    <Card>
      <CardHeader className="py-3 flex-wrap">
        <div>
          <CardTitle>
            ClearPath Deterministic Policy Rulebook ({rules.length} Rules)
          </CardTitle>
          <p className="text-xs text-[#64748B] mt-0.5">
            Every rule binds to verbatim late-2026 non-bank consumer finance
            citations. Changes take effect immediately on all Pre-Flight and
            Queue scans.
          </p>
        </div>

        {canEdit && (
          <Button
            variant="primary"
            size="sm"
            onClick={() => setAddOpen(true)}
          >
            <Plus className="h-3.5 w-3.5" />
            Add Custom Rule
          </Button>
        )}
      </CardHeader>

      {/* Filter Bar */}
      <div className="px-4 py-2.5 bg-[#F8FAFC] border-b border-[#E2E8F0] flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="h-3.5 w-3.5 text-[#94A3B8] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search rule ID, statute, or keyword..."
            className="pl-8 h-8 text-xs"
          />
        </div>

        <div className="w-56">
          <Select
            aria-label="Filter by rule domain"
            value={domainFilter}
            onChange={(e) => setDomainFilter(e.target.value)}
            className="h-8 text-xs"
          >
            <option value="ALL">All Regulatory Domains</option>
            {RULE_DOMAIN_VALUES.map((dom) => (
              <option key={dom} value={dom}>
                {RULE_DOMAIN_LABELS[dom]}
              </option>
            ))}
          </Select>
        </div>

        <div className="inline-flex items-center bg-[#F1F5F9] p-0.5 rounded-md border border-[#E2E8F0]">
          {(['ALL', 'ACTIVE', 'DISABLED', 'CUSTOM'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setStatusFilter(tab)}
              className={
                statusFilter === tab
                  ? 'px-2.5 py-1 text-[11px] font-medium rounded-[5px] bg-white text-[#0F172A] shadow-xs cursor-pointer'
                  : 'px-2.5 py-1 text-[11px] font-medium rounded-[5px] text-[#64748B] hover:text-[#0F172A] cursor-pointer'
              }
            >
              {tab === 'ALL'
                ? 'All'
                : tab === 'ACTIVE'
                  ? 'Active'
                  : tab === 'DISABLED'
                    ? 'Disabled'
                    : 'Custom'}
            </button>
          ))}
        </div>

        <span className="ml-auto font-mono text-[11px] text-[#64748B] tabular-nums">
          {filteredRules.length} of {rules.length} shown
        </span>
      </div>

      {loading ? (
        <CardContent className="py-10 text-center text-xs text-[#64748B]">
          Loading ClearPath policy rulebook...
        </CardContent>
      ) : filteredRules.length === 0 ? (
        <CardContent className="py-10 text-center text-xs text-[#64748B]">
          No rules match your current search or domain filter.
        </CardContent>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                <th className="py-2.5 px-4">Rule ID &amp; Policy Name</th>
                <th className="py-2.5 px-3">Scope</th>
                <th className="py-2.5 px-3">Verbatim Statutory Citation</th>
                <th className="py-2.5 px-3">Severity</th>
                <th className="py-2.5 px-4 text-right">Enabled</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9] text-xs">
              {filteredRules.map((rule) => (
                <tr
                  key={rule.id}
                  className={
                    rule.isActive
                      ? 'hover:bg-[#F8FAFC]'
                      : 'bg-[#F8FAFC]/60 opacity-65'
                  }
                >
                  <td className="py-3 px-4 max-w-[360px]">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <Badge tone="slate" size="xs" mono>
                        {rule.id}
                      </Badge>
                      <Badge tone="neutral" size="xs">
                        {RULE_DOMAIN_LABELS[rule.domain]}
                      </Badge>
                      {!rule.isSystem && (
                        <Badge tone="blue" size="xs">
                          Custom
                        </Badge>
                      )}
                    </div>
                    <div className="font-semibold text-[#0F172A] mt-1">
                      {rule.name}
                    </div>
                    <p className="text-[11.5px] text-[#64748B] mt-0.5 leading-snug">
                      {rule.description}
                    </p>
                  </td>

                  <td className="py-3 px-3">
                    <div className="flex flex-wrap gap-1 max-w-[170px]">
                      {rule.products.map((p) => (
                        <ProductBadge key={p} product={p} />
                      ))}
                      {rule.channels.map((c) => (
                        <ChannelBadge key={c} channel={c} />
                      ))}
                    </div>
                  </td>

                  <td className="py-3 px-3 max-w-[240px]">
                    <div className="font-mono text-[11px] text-[#334155] leading-snug">
                      {rule.statutoryCitation}
                    </div>
                  </td>

                  <td className="py-3 px-3 whitespace-nowrap">
                    {canEdit ? (
                      <div className="w-32">
                        <Select
                          aria-label={`Severity for ${rule.id}`}
                          value={rule.severity}
                          disabled={mutatingRuleId === rule.id}
                          onChange={(e) =>
                            void patchRule(rule, {
                              severity: e.target.value as Severity,
                            })
                          }
                          className="h-7 text-xs"
                        >
                          {SEVERITY_VALUES.map((sev) => (
                            <option key={sev} value={sev}>
                              {SEVERITY_LABELS[sev]}
                            </option>
                          ))}
                        </Select>
                      </div>
                    ) : (
                      <SeverityBadge severity={rule.severity} size="xs" />
                    )}
                  </td>

                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <div className="inline-flex items-center justify-end">
                      <Switch
                        checked={rule.isActive}
                        disabled={!canEdit || mutatingRuleId === rule.id}
                        tone="emerald"
                        size="sm"
                        aria-label={`Toggle ${rule.id}`}
                        onCheckedChange={(checked) =>
                          void patchRule(rule, { isActive: checked })
                        }
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Lightweight + Add Custom Rule Dialog */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#0F172A]" />
              Add Custom ClearPath Compliance Rule
            </DialogTitle>
            <DialogDescription>
              Custom phrase or regex guardrails execute inside the deterministic
              &lt;50ms engine immediately upon saving.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateCustomRule}>
            <DialogBody className="space-y-3.5">
              <div>
                <FieldLabel htmlFor="cr-name" required>
                  Rule Name
                </FieldLabel>
                <Input
                  id="cr-name"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder="e.g., Prohibited 'Risk-Free' Lending Claim"
                />
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <FieldLabel htmlFor="cr-product">Product</FieldLabel>
                  <Select
                    id="cr-product"
                    value={customProduct}
                    onChange={(e) =>
                      setCustomProduct(e.target.value as Product | 'ALL')
                    }
                  >
                    <option value="ALL">All Products</option>
                    {PRODUCT_VALUES.map((p) => (
                      <option key={p} value={p}>
                        {PRODUCT_LABELS[p]}
                      </option>
                    ))}
                  </Select>
                </div>

                <div>
                  <FieldLabel htmlFor="cr-channel">Channel</FieldLabel>
                  <Select
                    id="cr-channel"
                    value={customChannel}
                    onChange={(e) =>
                      setCustomChannel(e.target.value as Channel | 'ALL')
                    }
                  >
                    <option value="ALL">All Channels</option>
                    {CHANNEL_VALUES.map((c) => (
                      <option key={c} value={c}>
                        {CHANNEL_LABELS[c]}
                      </option>
                    ))}
                  </Select>
                </div>

                <div>
                  <FieldLabel htmlFor="cr-severity">Severity</FieldLabel>
                  <Select
                    id="cr-severity"
                    value={customSeverity}
                    onChange={(e) =>
                      setCustomSeverity(e.target.value as Severity)
                    }
                  >
                    {SEVERITY_VALUES.map((s) => (
                      <option key={s} value={s}>
                        {SEVERITY_LABELS[s]}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              <div>
                <FieldLabel htmlFor="cr-citation" required>
                  Statutory or Internal Policy Citation
                </FieldLabel>
                <Input
                  id="cr-citation"
                  value={customCitation}
                  onChange={(e) => setCustomCitation(e.target.value)}
                  className="font-mono text-xs"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <FieldLabel htmlFor="cr-pattern" required className="mb-0">
                    Match Phrase or Regex Pattern
                  </FieldLabel>
                  <Switch
                    checked={customIsRegex}
                    onCheckedChange={setCustomIsRegex}
                    size="sm"
                    tone="blue"
                    label="Regex Mode"
                  />
                </div>
                <Input
                  id="cr-pattern"
                  value={customPattern}
                  onChange={(e) => setCustomPattern(e.target.value)}
                  placeholder={
                    customIsRegex
                      ? '\\b(?:risk[- ]free|100%\\s+approval)\\b'
                      : 'risk-free'
                  }
                  className="font-mono text-xs"
                />
              </div>

              <div>
                <FieldLabel htmlFor="cr-desc">
                  Compliance Rationale / Explanation
                </FieldLabel>
                <Textarea
                  id="cr-desc"
                  rows={2}
                  value={customDescription}
                  onChange={(e) => setCustomDescription(e.target.value)}
                  placeholder="Why this phrase is restricted under ClearPath policy..."
                  className="min-h-[60px]"
                />
              </div>

              <div>
                <FieldLabel htmlFor="cr-fix">
                  Suggested Compliant Rewrite (1-Click Fix)
                </FieldLabel>
                <Input
                  id="cr-fix"
                  value={customSuggestedFix}
                  onChange={(e) => setCustomSuggestedFix(e.target.value)}
                  placeholder="e.g., Check your rate with a soft credit pull (subject to credit approval)."
                />
              </div>
            </DialogBody>

            <DialogFooter>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setAddOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                loading={savingCustom}
              >
                Save &amp; Activate Rule
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
