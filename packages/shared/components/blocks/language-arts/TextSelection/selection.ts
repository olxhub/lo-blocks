// packages/shared/components/blocks/language-arts/TextSelection/selection.ts
//
// The stored answer (atomic token indices) and what is derived from it.

import type { HighlightSpan } from '@/lib/highlight';
import type { Span, TextSelectionModel } from './types';

/**
 * Ascending, unique, existing token indices. Others are dropped: they can only
 * come from a different version of the content.
 */
export function canonicalizeSelection(model: TextSelectionModel, selection: readonly number[]): number[] {
  return [...new Set(selection)]
    .filter(i => Number.isInteger(i) && i >= 0 && i < model.tokens.length)
    .sort((a, b) => a - b);
}

export function unitTokens(model: TextSelectionModel, unit: number): number[] {
  const { start, end } = model.units[unit].tokens;
  return Array.from({ length: end - start }, (_, i) => start + i);
}

/** Join neighbours when `joins` accepts the display text between them. */
function coalesce(spans: Span[], text: string, joins: (gap: string) => boolean): Span[] {
  const result: Span[] = [];
  for (const span of spans) {
    const last = result[result.length - 1];
    if (last && joins(text.slice(last.end, span.start))) last.end = span.end;
    else result.push({ ...span });
  }
  return result;
}

/**
 * Punctuation between two selected neighbouring words is taken as selected,
 * since the learner cannot select it separately: "housing markets,
 * affordability" is one phrase. A line or block break always separates.
 */
function phrases(model: TextSelectionModel, tokens: number[]): Span[] {
  const runs: number[][] = [];
  for (const i of tokens) {
    const run = runs[runs.length - 1];
    if (run && run[run.length - 1] === i - 1) run.push(i);
    else runs.push([i]);
  }
  return runs.flatMap(run => coalesce(run.map(i => model.tokens[i]), model.text, gap => !gap.includes('\n')))
    .map(({ start, end }) => ({ start, end }));
}

/** Fully selected units, and the tokens of any partly selected ones. */
function selectedUnits(model: TextSelectionModel, selection: readonly number[]) {
  const chosen = new Set(canonicalizeSelection(model, selection));
  const full = model.units.filter((_, u) => unitTokens(model, u).every(i => chosen.has(i)));
  for (const { tokens } of full) {
    for (let i = tokens.start; i < tokens.end; i++) chosen.delete(i);
  }
  return { full: full.map(unit => unit.display), loose: [...chosen] };
}

/** Sorted, non-overlapping ranges of `model.text`. */
export function selectionToSpans(model: TextSelectionModel, selection: readonly number[]): HighlightSpan[] {
  let spans: Span[];
  if (model.unit === 'word') {
    spans = phrases(model, canonicalizeSelection(model, selection));
  } else {
    // Loose tokens arise only from an answer stored under another unit; show
    // exactly those, not the whole unit.
    const { full, loose } = selectedUnits(model, selection);
    const all = [...full, ...phrases(model, loose)].sort((a, b) => a.start - b.start);
    spans = coalesce(all, model.text, gap => /^[ \t]*$/.test(gap));
  }
  return spans.map(({ start, end }) => ({ offset: start, length: end - start }));
}

/** Phrases in word mode; otherwise one string per fully selected unit. */
export function selectedSegments(model: TextSelectionModel, selection: readonly number[]): string[] {
  const spans = model.unit === 'word'
    ? phrases(model, canonicalizeSelection(model, selection))
    : selectedUnits(model, selection).full;
  return spans.map(({ start, end }) => model.text.slice(start, end));
}
