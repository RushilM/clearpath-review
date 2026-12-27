'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  CHANNEL_LABELS,
  PRODUCT_LABELS,
  type Channel,
  type Product,
  type Severity,
} from '@/lib/domain/enums';
import { cn } from '@/lib/utils';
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
  StatusDot,
  Textarea,
} from '@/components/ui';
import {
  formatProductChannel,
  toPlainEnglishGuidance,
} from '@/components/marketer/marketer-helpers';

interface CsvPreviewFinding {
  ruleId: string;
  severity: Severity;
  title: string;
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
  }>;
  batchId?: string;
}

export interface CsvImportPanelProps {
  onSuccessClose?: () => void;
}

export function CsvImportPanel({ onSuccessClose }: CsvImportPanelProps) {
  const router = useRouter();
  const {
    persona,
    actorName,
    actorRole,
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

  const destinationRoute = persona === 'MARKETER' ? '/campaigns' : '/queue';
  const destinationLabel =
    persona === 'MARKETER' ? 'View My Campaigns' : 'Open Inbox';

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
          errBody.error || `Could not read spreadsheet (HTTP ${res.status})`,
        );
      }

      const data = (await res.json()) as CsvImportPreviewResponse;
      setPreview(data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to parse CSV spreadsheet.',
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
      setFileName('clearpath_campaign_tracker.csv (5 rows)');
      await runPreview(text);
      toast.info('Loaded sample spreadsheet', {
        description: 'Review the rows below before submitting.',
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to load sample CSV.',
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
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'clearpath_campaign_tracker.csv';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch {
      toast.error('Could not download sample CSV');
    }
  };

  const handleFile = async (file: File) => {
    if (
      !file.name.toLowerCase().endsWith('.csv') &&
      !file.type.includes('csv') &&
      !file.type.includes('text')
    ) {
      setError('Please select a .csv file exported from Excel or Sheets.');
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
      await refreshWorkspaceCounts();
      bumpWorkspaceRevision();

      toast.success(
        `Imported ${data.importedCount} campaign${
          data.importedCount === 1 ? '' : 's'
        } for review`,
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to complete CSV import.',
      );
    } finally {
      setCommitting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Sample actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-ink-secondary">
          Upload an Excel or Google Sheets CSV export, or load a sample tracker
          to preview how rows are mapped.
        </p>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button variant="outline" size="xs" onClick={handleDownloadSample}>
            <Download className="h-3.5 w-3.5 text-ink-tertiary" />
            <span>Download sample CSV</span>
          </Button>
          <Button
            variant="secondary"
            size="xs"
            loading={loadingSample}
            onClick={() => void handleLoadSampleCsv()}
          >
            <Sparkles className="h-3.5 w-3.5 text-ink-tertiary" />
            <span>Load sample tracker (5 rows)</span>
          </Button>
        </div>
      </div>

      {/* Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={handleDrop}
        onClick={() => fileInputRef.current?.click()}
        className={cn(
          'rounded-lg border border-dashed p-5 text-center transition-colors duration-100 cursor-pointer',
          dragActive
            ? 'border-focus bg-focus-soft'
            : 'border-line-strong bg-canvas hover:bg-surface-hover',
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
        <Upload
          className="h-4 w-4 text-ink-tertiary mx-auto mb-1.5"
          aria-hidden="true"
        />
        <div className="text-[13px] font-medium text-ink">
          {fileName ? (
            <span className="inline-flex items-center gap-1.5">
              <FileSpreadsheet
                className="h-4 w-4 text-success"
                aria-hidden="true"
              />
              <span>{fileName}</span>
            </span>
          ) : (
            'Drop a .csv file here, or click to browse'
          )}
        </div>
        <p className="text-xs text-ink-tertiary mt-1">
          Columns: Asset_Title, Product, Channel, Copy_Text, Submitter,
          Target_Launch
        </p>
      </div>

      {/* Collapsible raw CSV paste */}
      <details className="group">
        <summary className="text-xs font-medium text-ink-secondary hover:text-ink cursor-pointer select-none">
          Paste or edit CSV text directly
        </summary>
        <div className="mt-2 space-y-2">
          <Textarea
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            rows={5}
            placeholder="Asset_Title,Product,Channel,Copy_Text,Submitter,Target_Launch"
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
                <span>Clear</span>
              </Button>
            )}
            <Button
              variant="outline"
              size="xs"
              loading={previewing}
              disabled={!csvText.trim()}
              onClick={() => void runPreview(csvText)}
            >
              Preview rows
            </Button>
          </div>
        </div>
      </details>

      {error && (
        <div className="rounded-md border border-danger-border bg-danger-bg px-3.5 py-2.5 text-xs text-danger-text">
          {error}
        </div>
      )}

      {/* Post-Commit Confirmation */}
      {commitResult && (
        <div className="rounded-lg border border-success-border bg-success-bg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <CheckCircle2
              className="h-4 w-4 text-success shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div className="space-y-0.5">
              <div className="text-[13px] font-semibold text-success-text">
                Imported {commitResult.importedCount} campaign
                {commitResult.importedCount === 1 ? '' : 's'} for review
              </div>
              <p className="text-xs text-success-text/90">
                Every row has been submitted and checked against live rates.
              </p>
            </div>
          </div>

          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              onSuccessClose?.();
              router.push(destinationRoute);
            }}
          >
            {destinationLabel}
          </Button>
        </div>
      )}

      {/* Normalized Preview Table */}
      {preview && preview.rows.length > 0 && (
        <div className="rounded-lg border border-line bg-surface overflow-hidden">
          <div className="px-4 py-3 border-b border-line-subtle bg-canvas flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-[13px] font-semibold text-ink tabular-nums">
                Preview ({preview.rows.length} rows)
              </div>
              <div className="text-xs text-ink-tertiary">
                Click any row to inspect extracted copy and notes.
              </div>
            </div>

            <Button
              variant="primary"
              size="sm"
              loading={committing}
              disabled={Boolean(commitResult)}
              onClick={() => void handleCommitImport()}
            >
              {commitResult
                ? 'Imported'
                : `Import all (${preview.rows.length})`}
            </Button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-line bg-canvas text-xs font-medium text-ink-tertiary">
                  <th className="py-2.5 px-4 font-medium">Campaign</th>
                  <th className="py-2.5 px-3 font-medium">Product · Channel</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">
                    Target launch
                  </th>
                  <th className="py-2.5 px-4 font-medium text-right whitespace-nowrap">
                    Pre-flight status
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-subtle text-xs">
                {preview.rows.map((row, idx) => {
                  const isExpanded = expandedRow === row.rowIndex;
                  const createdAsset = commitResult?.createdAssets?.[idx];
                  const productNormalized =
                    row.rawProduct &&
                    row.rawProduct.toUpperCase() !== row.product &&
                    row.rawProduct.toLowerCase() !==
                      PRODUCT_LABELS[row.product].toLowerCase();
                  const channelNormalized =
                    row.rawChannel &&
                    row.rawChannel.toUpperCase() !== row.channel &&
                    row.rawChannel.toLowerCase() !==
                      CHANNEL_LABELS[row.channel].toLowerCase();

                  const hasCritical = row.findings?.some(
                    (f) => f.severity === 'CRITICAL',
                  );

                  return (
                    <React.Fragment key={row.rowIndex}>
                      <tr
                        onClick={() =>
                          setExpandedRow(isExpanded ? null : row.rowIndex)
                        }
                        className="hover:bg-canvas cursor-pointer transition-colors duration-100"
                      >
                        <td className="py-2.5 px-4 max-w-[260px]">
                          <div className="font-medium text-ink truncate">
                            {row.title}
                          </div>
                          {row.submitter && (
                            <div className="text-[11.5px] text-ink-tertiary truncate">
                              {row.submitter}
                            </div>
                          )}
                        </td>

                        <td className="py-2.5 px-3">
                          <div className="text-ink-secondary whitespace-nowrap">
                            {formatProductChannel(row.product, row.channel)}
                          </div>
                          {(productNormalized || channelNormalized) && (
                            <div className="text-[11px] text-ink-muted">
                              Mapped from{' '}
                              {[
                                productNormalized ? row.rawProduct : null,
                                channelNormalized ? row.rawChannel : null,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </div>
                          )}
                        </td>

                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {row.targetLaunchDate ? (
                            <span className="text-ink-secondary tabular-nums">
                              {row.targetLaunchDate}
                            </span>
                          ) : (
                            <span className="text-warning-text">
                              No date set
                            </span>
                          )}
                        </td>

                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          {row.findingCount === 0 ? (
                            <StatusDot
                              tone="success"
                              label="Ready to submit"
                              className="justify-end"
                            />
                          ) : (
                            <StatusDot
                              tone={hasCritical ? 'danger' : 'warning'}
                              emphasis="semantic"
                              label={`${row.findingCount} ${
                                row.findingCount === 1 ? 'item' : 'items'
                              } to check`}
                              className="justify-end tabular-nums"
                            />
                          )}
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-canvas">
                          <td colSpan={4} className="px-4 py-3 space-y-2.5">
                            {row.rawContent && (
                              <p className="rounded-md border border-line bg-surface p-3 text-xs text-ink-secondary leading-relaxed whitespace-pre-wrap">
                                {row.rawContent}
                              </p>
                            )}

                            {row.findings && row.findings.length > 0 && (
                              <ul className="space-y-1 text-xs text-ink-secondary">
                                {row.findings.map((finding, fIdx) => (
                                  <li
                                    key={`${finding.ruleId}-${fIdx}`}
                                    className="flex items-start gap-2"
                                  >
                                    <StatusDot
                                      tone={
                                        finding.severity === 'CRITICAL'
                                          ? 'danger'
                                          : 'warning'
                                      }
                                      className="mt-1.5"
                                    />
                                    <span>
                                      {toPlainEnglishGuidance(finding.title) ||
                                        finding.title}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            )}

                            {createdAsset && (
                              <div>
                                <Link
                                  href={`/assets/${encodeURIComponent(
                                    createdAsset.id,
                                  )}`}
                                  className="text-xs font-medium text-ink hover:underline"
                                >
                                  Open imported campaign
                                </Link>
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
        </div>
      )}
    </div>
  );
}

export interface CsvImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CsvImportDialog({ open, onOpenChange }: CsvImportDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="2xl">
        <DialogHeader>
          <DialogTitle>Import spreadsheet (CSV)</DialogTitle>
          <DialogDescription>
            Bring campaigns from a spreadsheet directly into ClearPath Review
            with automatic product, channel, and copy checks.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <CsvImportPanel onSuccessClose={() => onOpenChange(false)} />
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
