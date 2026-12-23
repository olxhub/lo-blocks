// packages/shared/components/blocks/language-arts/TextSelection/marks.ts
//
// The learner's answer. Stored as selections, here also called records; in
// memory, marks: a set of (choice, category) pairs.
//
//   normalize = readRecords -> checkCategories -> resolveRecords -> toMarks    (decode)
//               -> groupMarks -> writeRecords                                  (encode)
//
// Any stored value decodes to marks that the passage supports. A record is
// kept whole or ignored whole: nothing is guessed, and nothing throws.
// normalize() is idempotent, and decode(encode(marks)) gives the same marks.

import { integers } from '@/lib/util';
import { addressOf, resolveAddress } from './address';
import { NO_CATEGORY, type Passage, type Run, type Selection, type TextRange } from './types';

/** Opaque: read it with the functions below. */
export type Marks = ReadonlySet<string>;

type CategorizedRun = { run: Run; category: string };

// Names of categories contain no colon: authoring.ts checks the attribute.
const markOf = (choiceIndex: number, category: string) => `${choiceIndex}:${category}`;
const choiceIndexOf = (mark: string) => Number(mark.slice(0, mark.indexOf(':')));

/** Without declared categories there is one implicit category. */
const categoriesOf = ({ categories }: Passage) => (categories.length ? categories : [NO_CATEGORY]);

export const normalize = (passage: Passage, stored: unknown): Selection[] =>
  encode(passage, decode(passage, stored));

export const decode = (passage: Passage, stored: unknown): Marks =>
  toMarks(passage, resolveRecords(passage, checkCategories(passage, readRecords(stored))));

export const encode = (passage: Passage, marks: Marks): Selection[] =>
  writeRecords(passage, groupMarks(passage, marks));

// --- The stages of normalize ---

/** 1. Shape: anything -> records with a string span. */
function readRecords(stored: unknown): { span: string; category?: unknown }[] {
  return Array.isArray(stored) ? stored.filter(record => typeof record?.span === 'string') : [];
}

/** 2. Categories: drop undeclared ones; ignore them when none are declared. */
function checkCategories(
  { categories }: Passage, records: { span: string; category?: unknown }[],
): { span: string; category: string }[] {
  if (!categories.length) return records.map(({ span }) => ({ span, category: NO_CATEGORY }));
  return records.flatMap(({ span, category }) =>
    (typeof category === 'string' && categories.includes(category) ? [{ span, category }] : []));
}

/** 3. Addresses: drop what does not resolve. */
function resolveRecords(passage: Passage, records: { span: string; category: string }[]): CategorizedRun[] {
  return records.flatMap(({ span, category }) => {
    const run = resolveAddress(passage, span);
    return run ? [{ run, category }] : [];
  });
}

/**
 * 4. Choices: a run counts only if it starts with the first piece of a choice
 * and ends with the last piece of one; then every choice between is marked.
 * Duplicates and overlaps collapse. Exported for grading.correctMarks().
 */
export function toMarks(passage: Passage, runs: CategorizedRun[]): Marks {
  return new Set(runs.flatMap(({ run, category }) => {
    const ends = choiceEndsOf(passage, run);
    if (!ends) return [];
    return integers(ends.from, ends.to).map(choiceIndex => markOf(choiceIndex, category));
  }));
}

/**
 * The choice that starts with the first piece of the run, and the one that
 * ends with its last. Null if either is missing.
 */
function choiceEndsOf({ choices }: Passage, run: Run): { from: number; to: number } | null {
  const from = choices.findIndex(choice => choice.first === run.first);
  const to = choices.findIndex(choice => choice.last === run.last);
  return from < 0 || to < 0 ? null : { from, to };
}

/** 5. Grouping: pick="piece" merges neighbours on a line; otherwise one run per choice. */
function groupMarks(passage: Passage, marks: Marks): CategorizedRun[] {
  return [NO_CATEGORY, ...passage.categories].flatMap(category => {
    const runs: CategorizedRun[] = [];
    passage.choices.forEach(({ first, last }, choiceIndex) => {
      if (!marks.has(markOf(choiceIndex, category))) return;
      const previous = runs[runs.length - 1];
      if (previous && extendsRun(passage, previous.run, first)) {
        previous.run.last = last;
      } else {
        runs.push({ run: { first, last }, category });
      }
    });
    return runs;
  });
}

function extendsRun({ pick, pieces, text }: Passage, { last }: Run, next: number): boolean {
  return pick === 'piece' && next === last + 1
    // Blocks are separated by line breaks too.
    && !text.slice(pieces[last].end, pieces[next].start).includes('\n');
}

/** 6. Writing: canonical addresses, in passage order. */
function writeRecords(passage: Passage, runs: CategorizedRun[]): Selection[] {
  return inOrder(passage, runs).map(({ run, category }) => ({
    span: addressOf(passage, run),
    ...(passage.categories.length && { category }),
  }));
}

function inOrder(passage: Passage, runs: CategorizedRun[]): CategorizedRun[] {
  const rank = ({ category }: CategorizedRun) => passage.categories.indexOf(category);
  return [...runs].sort((a, b) => a.run.first - b.run.first || rank(a) - rank(b));
}

// --- Reading marks ---

/** Null if not selected. If several are stored, the first in declared order. */
export function categoryOf(passage: Passage, marks: Marks, choiceIndex: number): string | null {
  return categoriesOf(passage).find(category => marks.has(markOf(choiceIndex, category))) ?? null;
}

/** In the given category, or in any. */
export function isSelected(marks: Marks, choiceIndex: number, category?: string): boolean {
  return category === undefined
    ? [...marks].some(mark => choiceIndexOf(mark) === choiceIndex)
    : marks.has(markOf(choiceIndex, category));
}

export function countSelected(marks: Marks): number {
  return new Set([...marks].map(choiceIndexOf)).size;
}

/** A selection as displayed. `from` and `to` are its choices; `category` may be NO_CATEGORY. */
export interface SelectedRange extends TextRange {
  from: number;
  to: number;
  text: string;
  category: string;
}

/** One for each record of encode(), in the same order. */
export function selectedRanges(passage: Passage, marks: Marks): SelectedRange[] {
  const { choices, text } = passage;
  return inOrder(passage, groupMarks(passage, marks)).map(({ run, category }) => {
    // Never null: groupMarks() makes its runs of choices.
    const { from, to } = choiceEndsOf(passage, run)!;
    const { start } = choices[from];
    const { end } = choices[to];
    return { from, to, start, end, text: text.slice(start, end), category };
  });
}

// --- Editing ---

/**
 * The one editing operation. Every choice between the choice indices `from`
 * and `to`, inclusive and in either order, ends with exactly `category`
 * (NO_CATEGORY when none are declared), or with none if `category` is null.
 * Indices outside the passage are clamped.
 */
export function setRange(
  passage: Passage, marks: Marks, from: number, to: number, category: string | null,
): Marks {
  // A category that the passage does not declare changes nothing.
  if (category !== null && !categoriesOf(passage).includes(category)) return marks;
  if (!Number.isInteger(from) || !Number.isInteger(to)) return marks;
  const lowest = Math.max(Math.min(from, to), 0);
  const highest = Math.min(Math.max(from, to), passage.choices.length - 1);
  const changed = integers(lowest, highest);
  return new Set([
    ...[...marks].filter(mark => !changed.includes(choiceIndexOf(mark))),
    ...(category === null ? [] : changed.map(choiceIndex => markOf(choiceIndex, category))),
  ]);
}
