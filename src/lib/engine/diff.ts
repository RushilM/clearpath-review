import { diffArrays, diffWords } from 'diff';
import type {
  DeltaDiffParagraph,
  DeltaDiffResult,
  DeltaDiffWordChange,
} from '@/lib/domain/types';

// ============================================================================
// ClearPath Review — v1 -> v2 Paragraph & Word-Level Delta Diff Engine
// Collapses unchanged previously verified paragraphs behind emerald
// "Verified in v{N} — 0 changes" badges so re-reviews take seconds.
// ============================================================================

export interface DeltaDiffParagraphWithBadge extends DeltaDiffParagraph {
  badge?: string;
}

export interface ComputeDeltaDiffOptions {
  fromVersionNumber?: number;
  toVersionNumber?: number;
}

function splitParagraphs(text: string): string[] {
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) return [];

  // Prefer double-newline paragraph separation; fall back to single newlines
  // when multi-line copy uses single line breaks.
  const hasBlankLineBreak = /\n[ \t]*\n/.test(normalized);
  const rawParts = hasBlankLineBreak
    ? normalized.split(/\n[ \t]*\n+/)
    : normalized.split(/\n+/);

  return rawParts
    .map((p) => p.replace(/[ \t]+/g, ' ').trim())
    .filter((p) => p.length > 0);
}

/**
 * Computes a paragraph-aligned, word-level delta diff between two immutable
 * asset versions, tagging identical blocks as verified unchanged.
 */
export function computeDeltaDiff(
  prevText: string,
  nextText: string,
  options?: ComputeDeltaDiffOptions,
): DeltaDiffResult & { paragraphs: DeltaDiffParagraphWithBadge[] } {
  const fromVersionNumber = options?.fromVersionNumber ?? 1;
  const toVersionNumber = options?.toVersionNumber ?? fromVersionNumber + 1;

  const prevParagraphs = splitParagraphs(prevText);
  const nextParagraphs = splitParagraphs(nextText);

  const arrayChanges = diffArrays(prevParagraphs, nextParagraphs);
  const paragraphs: DeltaDiffParagraphWithBadge[] = [];

  let idx = 0;
  let cursor = 0;

  while (cursor < arrayChanges.length) {
    const part = arrayChanges[cursor];

    if (!part.added && !part.removed) {
      for (const value of part.value) {
        paragraphs.push({
          index: idx++,
          status: 'UNCHANGED',
          verifiedInPrevious: true,
          badge: `Verified in v${fromVersionNumber} — 0 changes`,
          previousText: value,
          currentText: value,
          wordChanges: [{ value }],
        });
      }
      cursor += 1;
      continue;
    }

    // Pair adjacent removed + added paragraph runs into MODIFIED paragraphs
    if (part.removed && cursor + 1 < arrayChanges.length && arrayChanges[cursor + 1].added) {
      const removedList = part.value;
      const addedList = arrayChanges[cursor + 1].value;
      const pairCount = Math.min(removedList.length, addedList.length);

      for (let i = 0; i < pairCount; i += 1) {
        const previousText = removedList[i];
        const currentText = addedList[i];
        const wordChanges: DeltaDiffWordChange[] = diffWords(
          previousText,
          currentText,
        ).map((chg) => ({
          value: chg.value,
          ...(chg.added ? { added: true } : {}),
          ...(chg.removed ? { removed: true } : {}),
        }));

        paragraphs.push({
          index: idx++,
          status: 'MODIFIED',
          verifiedInPrevious: false,
          previousText,
          currentText,
          wordChanges,
        });
      }

      for (let i = pairCount; i < removedList.length; i += 1) {
        paragraphs.push({
          index: idx++,
          status: 'REMOVED',
          verifiedInPrevious: false,
          previousText: removedList[i],
          currentText: '',
          wordChanges: [{ value: removedList[i], removed: true }],
        });
      }

      for (let i = pairCount; i < addedList.length; i += 1) {
        paragraphs.push({
          index: idx++,
          status: 'ADDED',
          verifiedInPrevious: false,
          previousText: '',
          currentText: addedList[i],
          wordChanges: [{ value: addedList[i], added: true }],
        });
      }

      cursor += 2;
      continue;
    }

    if (part.removed) {
      for (const value of part.value) {
        paragraphs.push({
          index: idx++,
          status: 'REMOVED',
          verifiedInPrevious: false,
          previousText: value,
          currentText: '',
          wordChanges: [{ value, removed: true }],
        });
      }
    } else if (part.added) {
      for (const value of part.value) {
        paragraphs.push({
          index: idx++,
          status: 'ADDED',
          verifiedInPrevious: false,
          previousText: '',
          currentText: value,
          wordChanges: [{ value, added: true }],
        });
      }
    }

    cursor += 1;
  }

  const totalParagraphs = paragraphs.length;
  const unchangedParagraphs = paragraphs.filter(
    (p) => p.status === 'UNCHANGED',
  ).length;
  const changedParagraphs = paragraphs.filter(
    (p) => p.status === 'MODIFIED',
  ).length;
  const addedParagraphs = paragraphs.filter((p) => p.status === 'ADDED').length;
  const removedParagraphs = paragraphs.filter(
    (p) => p.status === 'REMOVED',
  ).length;

  const percentUnchanged =
    totalParagraphs > 0
      ? Math.round((unchangedParagraphs / totalParagraphs) * 100)
      : 100;

  const deltaParts: string[] = [];
  if (changedParagraphs > 0) deltaParts.push(`${changedParagraphs} modified`);
  if (addedParagraphs > 0) deltaParts.push(`${addedParagraphs} added`);
  if (removedParagraphs > 0) deltaParts.push(`${removedParagraphs} removed`);

  const summary =
    deltaParts.length === 0
      ? `All ${totalParagraphs} paragraph(s) verified unchanged from v${fromVersionNumber}.`
      : `${unchangedParagraphs} of ${totalParagraphs} paragraph(s) verified unchanged from v${fromVersionNumber} (${percentUnchanged}% skipped); ${deltaParts.join(', ')}.`;

  return {
    fromVersionNumber,
    toVersionNumber,
    totalParagraphs,
    unchangedParagraphs,
    changedParagraphs,
    addedParagraphs,
    removedParagraphs,
    percentUnchanged,
    summary,
    paragraphs,
  };
}
