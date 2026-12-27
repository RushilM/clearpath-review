'use client';

import * as React from 'react';
import { toast } from 'sonner';
import { Plus, Search } from 'lucide-react';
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
import { cn } from '@/lib/utils';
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
  Switch,
  Textarea,
  getSeverityDotTone,
} from '@/components/ui';
import { useWorkspace } from '@/components/shell';

interface RulebookTableProps {
  rules: RuleDTO[];
  loading: boolean;
  canEdit: boolean;
  onRulesChanged: () => Promise<void>;
}

function formatRuleScope(rule: RuleDTO): string {
  const products = rule.products.includes('ALL')
    ? 'All products'
    : rule.products
        .map((p) => (p === 'ALL' ? 'All products' : PRODUCT_LABELS[p]))
        .join(', ');
  const channels = rule.channels.includes('ALL')
    ? 'All channels'
    : rule.channels
        .map((c) => (c === 'ALL' ? 'All channels' : CHANNEL_LABELS[c]))
        .join(', ');
  if (products === 'All products' && channels === 'All channels') {
    return 'All products & channels';
  }
  return `${products} · ${channels}`;
}

export function RulebookTable({
  rules,
  loading,
  canEdit,
  onRulesChanged,
}: RulebookTableProps) {
  const { actorName, actorRole } = useWorkspace();

  const [search, setSearch] = React.useState('');
  const [domainFilter, setDomainFilter] = React.useState<string>('ALL');
  const [statusFilter, setStatusFilter] = React.useState<
    'ALL' | 'ACTIVE' | 'DISABLED' | 'CUSTOM'
  >('ALL');
  const [mutatingRuleId, setMutatingRuleId] = React.useState<string | null>(
    null,
  );

  // Add Rule Dialog State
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
    'ClearPath Internal Marketing Policy § 4.2',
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
      toast.success(`Updated ${rule.id}`, {
        description:
          patch.isActive !== undefined
            ? `Rule ${patch.isActive ? 'enabled' : 'disabled'} for live compliance scans.`
            : `Severity updated to ${patch.severity ? SEVERITY_LABELS[patch.severity] : ''}.`,
      });
    } catch (err) {
      toast.error(`Could not update ${rule.id}`, {
        description:
          err instanceof Error ? err.message : 'Unable to save rule change.',
      });
    } finally {
      setMutatingRuleId(null);
    }
  };

  const handleCreateCustomRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customName.trim() || !customPattern.trim() || !customCitation.trim()) {
      toast.warning('Missing required fields', {
        description: 'Rule name, citation, and match pattern are required.',
      });
      return;
    }

    if (customIsRegex) {
      try {
        new RegExp(customPattern.trim(), 'i');
      } catch {
        toast.error('Invalid regular expression', {
          description: 'Check your syntax or turn off regex mode for phrase matching.',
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

      toast.success('Custom rule created', {
        description: 'Active immediately across pre-flight, queue, and partner scans.',
      });
    } catch (err) {
      toast.error('Could not create rule', {
        description:
          err instanceof Error ? err.message : 'Failed to save custom rule.',
      });
    } finally {
      setSavingCustom(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Quiet Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-0">
          <div className="relative flex-1 min-w-[220px] max-w-xs">
            <Search
              className="h-3.5 w-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search rules or citations..."
              className="pl-8"
              aria-label="Search compliance rules"
            />
          </div>

          <div className="w-52">
            <Select
              aria-label="Filter by regulatory domain"
              value={domainFilter}
              onChange={(e) => setDomainFilter(e.target.value)}
            >
              <option value="ALL">All domains</option>
              {RULE_DOMAIN_VALUES.map((dom) => (
                <option key={dom} value={dom}>
                  {RULE_DOMAIN_LABELS[dom]}
                </option>
              ))}
            </Select>
          </div>

          <div className="inline-flex items-center bg-surface-subtle p-0.5 rounded-md border border-line">
            {(['ALL', 'ACTIVE', 'DISABLED', 'CUSTOM'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={cn(
                  'px-2.5 py-1 text-xs font-medium rounded-[5px] transition-colors duration-100 cursor-pointer',
                  statusFilter === tab
                    ? 'bg-surface text-ink border border-line'
                    : 'text-ink-secondary border border-transparent hover:text-ink',
                )}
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
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <span className="text-xs text-ink-tertiary tabular-nums">
            {filteredRules.length} of {rules.length} rules
          </span>
          {canEdit && (
            <Button
              variant="primary"
              size="sm"
              onClick={() => setAddOpen(true)}
            >
              <Plus className="h-3.5 w-3.5" />
              Add Rule
            </Button>
          )}
        </div>
      </div>

      {/* Hairline Rulebook Table */}
      <div className="rounded-lg border border-line bg-surface overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-2.5">
            {[1, 2, 3, 4, 5].map((i) => (
              <div
                key={i}
                className="h-12 rounded-md bg-canvas animate-pulse"
              />
            ))}
          </div>
        ) : filteredRules.length === 0 ? (
          <div className="py-12 px-6 text-center text-xs text-ink-tertiary">
            No rules match your current search or filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-line bg-canvas">
                  <th
                    scope="col"
                    className="py-2.5 px-4 text-xs font-medium text-ink-tertiary"
                  >
                    Rule
                  </th>
                  <th
                    scope="col"
                    className="py-2.5 px-4 text-xs font-medium text-ink-tertiary"
                  >
                    Citation
                  </th>
                  <th
                    scope="col"
                    className="py-2.5 px-4 text-xs font-medium text-ink-tertiary"
                  >
                    Scope
                  </th>
                  <th
                    scope="col"
                    className="py-2.5 px-4 text-xs font-medium text-ink-tertiary w-32"
                  >
                    Severity
                  </th>
                  <th
                    scope="col"
                    className="py-2.5 px-4 text-xs font-medium text-ink-tertiary text-right w-24"
                  >
                    Active
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-subtle text-xs">
                {filteredRules.map((rule) => (
                  <tr
                    key={rule.id}
                    className={cn(
                      'transition-colors duration-100',
                      rule.isActive
                        ? 'hover:bg-canvas'
                        : 'bg-canvas/70 opacity-60',
                    )}
                  >
                    <td className="py-3.5 px-4 max-w-[380px]">
                      <div className="flex items-baseline gap-2 flex-wrap">
                        <span className="text-[13px] font-medium text-ink">
                          {rule.name}
                        </span>
                        <span className="text-[11px] text-ink-tertiary tabular-nums">
                          {rule.id}
                        </span>
                        {!rule.isSystem && (
                          <span className="text-[11px] text-info-text font-medium">
                            Custom
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-ink-secondary mt-0.5 leading-relaxed">
                        {rule.description}
                      </p>
                    </td>

                    <td className="py-3.5 px-4 text-ink-secondary max-w-[230px]">
                      <div className="leading-snug">
                        {rule.statutoryCitation}
                      </div>
                      <div className="text-[11px] text-ink-tertiary mt-0.5">
                        {RULE_DOMAIN_LABELS[rule.domain]}
                      </div>
                    </td>

                    <td className="py-3.5 px-4 text-ink-secondary max-w-[180px]">
                      {formatRuleScope(rule)}
                    </td>

                    <td className="py-3.5 px-4 whitespace-nowrap">
                      {canEdit ? (
                        <Select
                          aria-label={`Severity for ${rule.id}`}
                          value={rule.severity}
                          disabled={mutatingRuleId === rule.id}
                          onChange={(e) =>
                            void patchRule(rule, {
                              severity: e.target.value as Severity,
                            })
                          }
                          className="h-7 text-xs w-28"
                        >
                          {SEVERITY_VALUES.map((sev) => (
                            <option key={sev} value={sev}>
                              {SEVERITY_LABELS[sev]}
                            </option>
                          ))}
                        </Select>
                      ) : (
                        <StatusDot
                          tone={getSeverityDotTone(rule.severity)}
                          label={SEVERITY_LABELS[rule.severity]}
                        />
                      )}
                    </td>

                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      {canEdit ? (
                        <div className="inline-flex items-center justify-end">
                          <Switch
                            checked={rule.isActive}
                            disabled={mutatingRuleId === rule.id}
                            tone="primary"
                            size="sm"
                            aria-label={`Toggle ${rule.id}`}
                            onCheckedChange={(checked) =>
                              void patchRule(rule, { isActive: checked })
                            }
                          />
                        </div>
                      ) : (
                        <span className="text-xs text-ink-tertiary">
                          {rule.isActive ? 'Enabled' : 'Disabled'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add Custom Rule Dialog */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>Add custom policy rule</DialogTitle>
            <DialogDescription>
              Custom phrase or regex checks execute inside ClearPath&apos;s
              deterministic engine immediately after saving.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateCustomRule}>
            <DialogBody className="space-y-3.5">
              <div>
                <FieldLabel htmlFor="cr-name" required>
                  Rule name
                </FieldLabel>
                <Input
                  id="cr-name"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder="e.g., Prohibited risk-free lending claim"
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
                    <option value="ALL">All products</option>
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
                    <option value="ALL">All channels</option>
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
                  Statutory or policy citation
                </FieldLabel>
                <Input
                  id="cr-citation"
                  value={customCitation}
                  onChange={(e) => setCustomCitation(e.target.value)}
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <FieldLabel htmlFor="cr-pattern" required className="mb-0">
                    Match phrase or regex
                  </FieldLabel>
                  <Switch
                    checked={customIsRegex}
                    onCheckedChange={setCustomIsRegex}
                    size="sm"
                    tone="primary"
                    label="Regex mode"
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
                  Compliance explanation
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
                  Suggested compliant rewrite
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
                Save rule
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
