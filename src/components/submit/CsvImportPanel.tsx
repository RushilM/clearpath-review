'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Inbox,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  CHANNEL_LABELS,
  PRODUCT_LABELS,
  type Channel,
  type Product,
  type RiskTier,
  type Severity,
} from '@/lib/domain/enums';
import { cn } from '@/lib/utils';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ChannelBadge,
  ProductBadge,
  RiskTierBadge,
  SeverityBadge,
  Textarea,
  useToast,
} from '@/components/ui';
import { useWorkspace } from '@/components/shell';

interface CsvPreviewFinding {
  ruleId: string;
  severity: Severity;
  title: string;
  statutoryCitation?: string;
}

interface CsvPreviewRow {
  rowIndex: number;
  externalRef: string;
  title: string;
  product: Product;
  rawProduct?: string;
  channel: Channel;
  rawChannel?: string;
  submitter?: string;
  targetLaunchDate?: string | null;
  partnerName?: string | null;
  warnings?: string[];
  missingFields?: string[];
  riskScore: number;
  riskTier: RiskTier;
  findingCount: number;
  findings?: CsvPreviewFinding[];
  rawContent?: string;
}

interface CsvImportPreviewResponse {
  rows: CsvPreviewRow[];
  totalRows: number;
  warningCount?: number;
  errors?: string[];
}

interface CsvImportCommitResponse {
  importedCount: number;
  createdAssets?: Array<{
    id: string;
    assetCode: string;
    title: string;
    riskTier: RiskTier;
    riskScore: number;
  }>;
  batchId?: string;
}

export function CsvImportPanel() {
  const { toast } = useToast();
  const {
    actorName,
    actorRole,
    markStepDone,
    refreshWorkspaceCounts,
    bumpWorkspaceRevision,
  } = useWorkspace();

  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const [csvText, setCsvText] = React.useState('');
  const [fileName, setFileName] = React.useState<string | null>(null);
  const [dragActive, setDragActive] = React.useState(false);

  const [loadingSample, setLoadingSample] = React.useState(false);
  const [previewing, setPreviewing] = React.useState(false);
  const [committing, setCommitting] = React.useState(false);
  const [preview, setPreview] = React.useState<CsvImportPreviewResponse | null>(
    null,
  );
  const [commitResult, setCommitResult] =
    React.useState<CsvImportCommitResponse | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [expandedRow, setExpandedRow] = React.useState<number | null>(null);

  const runPreview = React.useCallback(async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) {
      setPreview(null);
      setError(null);
      return;
    }

    setPreviewing(true);
    setError(null);
    setCommitResult(null);

    try {
      const res = await fetch('/api/assets/import-csv', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          csvText: trimmed,
          commit: false,
        }),
      });

      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(
          errBody.error || `Failed to parse CSV preview (HTTP ${res.status})`,
        );
      }

      const data = (await res.json()) as CsvImportPreviewResponse;
      setPreview(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to parse CSV tracker.',
      );
      setPreview(null);
    } finally {
      setPreviewing(false);
    }
  }, []);

  const handleLoadSampleCsv = async () => {
    setLoadingSample(true);
    setError(null);
    try {
      const res = await fetch('/api/assets/sample-csv', { cache: 'no-store' });
      if (!res.ok) {
        throw new Error(`Could not load sample CSV (HTTP ${res.status})`);
      }
      const text = await res.text();
      setCsvText(text);
      setFileName('clearpath_legacy_tracker.csv (5 rows)');
      await runPreview(text);
      toast({
        title: 'Loaded sample ClearPath Excel tracker',
        description:
          'Normalized aliases (PL → PERSONAL_LOAN, Google Ads → PAID_SEARCH) and pre-scored all rows.',
        variant: 'info',
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to load sample CSV tracker.',
      );
    } finally {
      setLoadingSample(false);
    }
  };

  const handleDownloadSample = async () => {
    try {
      const res = await fetch('/api/assets/sample-csv', { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'clearpath_legacy_tracker.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      toast({
        title: 'Download failed',
        description: 'Could not download sample CSV file.',
        variant: 'error',
      });
    }
  };

  const handleFile = async (file: File) => {
    if (!file.name.toLowerCase().endsWith('.csv') && !file.type.includes('csv') && !file.type.includes('text')) {
      setError('Please upload a .csv file exported from Excel or Google Sheets.');
      return;
    }
    const text = await file.text();
    setCsvText(text);
    setFileName(file.name);
    await runPreview(text);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleFile(file);
    }
  };

  const handleCommitImport = async () => {
    if (!csvText.trim()) return;
    setCommitting(true);
    setError(null);
    try {
      const res = await fetch('/api/assets/import-csv', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          csvText: csvText.trim(),
          commit: true,
          actorName,
          actorRole,
        }),
      });

      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(
          errBody.error || `CSV import failed (HTTP ${res.status})`,
        );
      }

      const data = (await res.json()) as CsvImportCommitResponse;
      setCommitResult(data);
      markStepDone('import-export-audit');
      await refreshWorkspaceCounts();
      bumpWorkspaceRevision();

      toast({
        title: `Imported ${data.importedCount} assets into Review Queue`,
        description:
          'All rows normalized, pre-triaged into risk tiers, and logged to the SHA-256 audit chain.',
        variant: 'success',
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to commit CSV import.',
      );
    } finally {
      setCommitting(false);
    }
  };

  const tierBreakdown = React.useMemo(() => {
    const counts = { t0: 0, t1: 0, t2: 0 };
    for (const row of preview?.rows ?? []) {
      if (row.riskTier === 'TIER_0_FAST_TRACK') counts.t0 += 1;
      else if (row.riskTier === 'TIER_1_ANALYST') counts.t1 += 1;
      else counts.t2 += 1;
    }
    return counts;
  }, [preview]);

  return (
    <div className="space-y-4">
      {/* Top Intake Dropzone + 1-Click Sample Actions */}
      <Card>
        <CardHeader className="py-3">
          <div>
            <CardTitle>Migrate Legacy Excel / CSV Compliance Tracker</CardTitle>
            <p className="text-xs text-[#64748B] mt-0.5">
              Zero Day-1 friction: normalizes messy column aliases (
              <span className="font-mono text-[#0F172A]">PL → PERSONAL_LOAN</span>,{' '}
              <span className="font-mono text-[#0F172A]">
                Google Ads → PAID_SEARCH
              </span>
              ), flags missing launch dates, and pre-triages every row before
              import.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              variant="outline"
              size="sm"
              onClick={handleDownloadSample}
            >
              <Download className="h-3.5 w-3.5" />
              Download Sample CSV
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={loadingSample}
              onClick={handleLoadSampleCsv}
            >
              <Sparkles className="h-3.5 w-3.5" />
              Load Sample ClearPath Tracker (5 rows)
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-3.5">
          {/* Drag-and-drop file uploader */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={cn(
              'rounded-lg border-2 border-dashed p-6 text-center transition-colors cursor-pointer',
              dragActive
                ? 'border-[#2563EB] bg-[#EFF6FF]/60'
                : 'border-[#CBD5E1] bg-[#F8FAFC] hover:border-[#94A3B8]',
            )}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFile(file);
                e.target.value = '';
              }}
            />
            <Upload className="h-5 w-5 text-[#475569] mx-auto mb-2" />
            <div className="text-[13px] font-medium text-[#0F172A]">
              {fileName ? (
                <span className="inline-flex items-center gap-1.5">
                  <FileSpreadsheet className="h-4 w-4 text-[#059669]" />
                  Loaded: <span className="font-mono text-xs">{fileName}</span>
                </span>
              ) : (
                'Drop a .csv compliance spreadsheet here, or click to browse'
              )}
            </div>
            <p className="text-xs text-[#64748B] mt-1">
              Supports columns: Campaign_ID, Asset_Title, Product, Channel,
              Copy_Text, Submitter, Target_Launch, Partner_Name
            </p>
          </div>

          {/* Optional Paste / Edit Raw CSV */}
          <details className="group">
            <summary className="text-xs font-medium text-[#475569] hover:text-[#0F172A] cursor-pointer select-none">
              View or paste raw CSV text
            </summary>
            <div className="mt-2 space-y-2">
              <Textarea
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                rows={6}
                placeholder="Campaign_ID,Asset_Title,Product,Channel,Copy_Text,Submitter,Target_Launch"
                className="font-mono text-xs"
              />
              <div className="flex items-center justify-end gap-2">
                {csvText && (
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={() => {
                      setCsvText('');
                      setFileName(null);
                      setPreview(null);
                      setCommitResult(null);
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Clear
                  </Button>
                )}
                <Button
                  variant="secondary"
                  size="xs"
                  loading={previewing}
                  disabled={!csvText.trim()}
                  onClick={() => void runPreview(csvText)}
                >
                  Parse & Pre-Scan CSV
                </Button>
              </div>
            </div>
          </details>

          {error && (
            <div className="p-3 rounded-md bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C] flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Post-Commit Success Banner */}
      {commitResult && (
        <Card className="border-[#A7F3D0] bg-[#ECFDF5]/60">
          <CardContent className="py-3.5 px-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="h-5 w-5 text-[#059669] shrink-0 mt-0.5" />
              <div>
                <div className="text-[13px] font-semibold text-[#065F46]">
                  Imported {commitResult.importedCount} legacy tracker items into
                  ClearPath Review Queue
                </div>
                <p className="text-xs text-[#047857] mt-0.5">
                  Each row has been hashed, pre-scored, and assigned to its SLA
                  risk tier.
                </p>
                {commitResult.createdAssets &&
                  commitResult.createdAssets.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 mt-2">
                      {commitResult.createdAssets.map((a) => (
                        <Link
                          key={a.id}
                          href={`/assets/${encodeURIComponent(a.id)}`}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-[#A7F3D0] text-[11px] font-mono text-[#065F46] hover:bg-[#ECFDF5]"
                        >
                          {a.assetCode}
                          <ArrowRight className="h-3 w-3" />
                        </Link>
                      ))}
                    </div>
                  )}
              </div>
            </div>
            <Link
              href="/queue"
              className="h-8 px-3 rounded-md bg-[#059669] text-white hover:bg-[#047857] inline-flex items-center gap-1.5 text-xs font-medium transition-colors"
            >
              <Inbox className="h-3.5 w-3.5" />
              Open Review Queue
            </Link>
          </CardContent>
        </Card>
      )}

      {/* Normalized Preview Table */}
      {preview && preview.rows.length > 0 && (
        <Card>
          <CardHeader className="py-3">
            <div className="space-y-0.5">
              <CardTitle>
                Normalized Pre-Triage Preview ({preview.rows.length} rows)
              </CardTitle>
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
                <span className="font-mono tabular-nums text-[#047857]">
                  {tierBreakdown.t0} Tier 0
                </span>
                <span>·</span>
                <span className="font-mono tabular-nums text-[#B45309]">
                  {tierBreakdown.t1} Tier 1
                </span>
                <span>·</span>
                <span className="font-mono tabular-nums text-[#B91C1C]">
                  {tierBreakdown.t2} Tier 2 Legal
                </span>
                {(preview.warningCount ?? 0) > 0 && (
                  <>
                    <span>·</span>
                    <span className="text-[#B45309] font-medium">
                      {preview.warningCount} normalization note(s)
                    </span>
                  </>
                )}
              </div>
            </div>

            <Button
              variant="primary"
              size="sm"
              loading={committing}
              disabled={Boolean(commitResult)}
              onClick={handleCommitImport}
            >
              <Inbox className="h-3.5 w-3.5" />
              {commitResult
                ? 'Imported into Queue'
                : `Import All (${preview.rows.length}) into Queue`}
            </Button>
          </CardHeader>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                  <th className="py-2.5 px-3.5">Ref / Asset Title</th>
                  <th className="py-2.5 px-3">Normalized Scope</th>
                  <th className="py-2.5 px-3">Target Launch</th>
                  <th className="py-2.5 px-3">Normalization Flags</th>
                  <th className="py-2.5 px-3 text-right">Pre-Scan Risk</th>
                  <th className="py-2.5 px-3.5">Predicted Tier</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9] text-xs">
                {preview.rows.map((row) => {
                  const isExpanded = expandedRow === row.rowIndex;
                  const productChanged =
                    row.rawProduct &&
                    row.rawProduct.toUpperCase() !== row.product &&
                    row.rawProduct.toLowerCase() !==
                      PRODUCT_LABELS[row.product].toLowerCase();
                  const channelChanged =
                    row.rawChannel &&
                    row.rawChannel.toUpperCase() !== row.channel &&
                    row.rawChannel.toLowerCase() !==
                      CHANNEL_LABELS[row.channel].toLowerCase();

                  return (
                    <React.Fragment key={row.rowIndex}>
                      <tr
                        onClick={() =>
                          setExpandedRow(isExpanded ? null : row.rowIndex)
                        }
                        className="hover:bg-[#F8FAFC] cursor-pointer transition-colors"
                      >
                        <td className="py-2.5 px-3.5 max-w-[260px]">
                          <div className="font-mono text-[10.5px] text-[#64748B]">
                            {row.externalRef}
                          </div>
                          <div className="font-medium text-[#0F172A] truncate">
                            {row.title}
                          </div>
                          {row.submitter && (
                            <div className="text-[11px] text-[#64748B] truncate">
                              {row.submitter}
                            </div>
                          )}
                        </td>

                        <td className="py-2.5 px-3">
                          <div className="flex flex-col gap-1 items-start">
                            <div className="flex items-center gap-1 flex-wrap">
                              {productChanged && (
                                <span className="font-mono text-[10px] text-[#94A3B8] line-through">
                                  {row.rawProduct}
                                </span>
                              )}
                              <ProductBadge product={row.product} />
                            </div>
                            <div className="flex items-center gap-1 flex-wrap">
                              {channelChanged && (
                                <span className="font-mono text-[10px] text-[#94A3B8] line-through">
                                  {row.rawChannel}
                                </span>
                              )}
                              <ChannelBadge channel={row.channel} />
                            </div>
                          </div>
                        </td>

                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {row.targetLaunchDate ? (
                            <span className="font-mono text-[11.5px] tabular-nums text-[#334155]">
                              {row.targetLaunchDate}
                            </span>
                          ) : (
                            <Badge tone="amber" size="xs">
                              Missing Launch Date
                            </Badge>
                          )}
                        </td>

                        <td className="py-2.5 px-3 max-w-[240px]">
                          {row.warnings && row.warnings.length > 0 ? (
                            <div className="space-y-1">
                              {row.warnings.slice(0, 2).map((w, idx) => (
                                <div
                                  key={idx}
                                  className="text-[11px] text-[#B45309] leading-snug"
                                >
                                  • {w}
                                </div>
                              ))}
                              {row.warnings.length > 2 && (
                                <span className="text-[10.5px] text-[#64748B]">
                                  +{row.warnings.length - 2} more
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-[#059669] text-[11px]">
                              Clean schema
                            </span>
                          )}
                        </td>

                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="font-mono text-xs font-semibold tabular-nums text-[#0F172A]">
                            {row.riskScore}/100
                          </div>
                          <div className="text-[11px] text-[#64748B] tabular-nums">
                            {row.findingCount} finding
                            {row.findingCount === 1 ? '' : 's'}
                          </div>
                        </td>

                        <td className="py-2.5 px-3.5 whitespace-nowrap">
                          <RiskTierBadge tier={row.riskTier} compact size="xs" />
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-[#F8FAFC]">
                          <td colSpan={6} className="px-4 py-3 space-y-2.5">
                            {row.rawContent && (
                              <div>
                                <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#64748B] mb-1">
                                  Extracted Copy
                                </div>
                                <div className="text-xs text-[#334155] bg-white border border-[#E2E8F0] rounded p-2.5 whitespace-pre-wrap">
                                  {row.rawContent}
                                </div>
                              </div>
                            )}

                            {row.findings && row.findings.length > 0 && (
                              <div>
                                <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#64748B] mb-1">
                                  Pre-Scan Findings ({row.findings.length})
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {row.findings.map((f, fIdx) => (
                                    <div
                                      key={`${f.ruleId}-${fIdx}`}
                                      className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-white border border-[#E2E8F0] text-[11px]"
                                    >
                                      <SeverityBadge
                                        severity={f.severity}
                                        size="xs"
                                      />
                                      <span className="font-mono font-semibold text-[#0F172A]">
                                        {f.ruleId}
                                      </span>
                                      <span className="text-[#475569]">
                                        {f.title}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
