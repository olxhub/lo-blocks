// packages/shared/components/blocks/language-arts/TextSelection/marks.ts
//
// The learner's answer. Stored as selections (addresses); in memory, marks: a
// set of (choice, category) pairs.
//
//   normalize = readRecords -> checkCategories -> resolveRecords -> toMarks    (decode)
//               -> groupMarks -> writeRecords                                  (encode)
//
// Any stored value decodes to marks that the passage supports. A record is
// kept whole or ignored whole: nothing is guessed, and nothing throws.

import { addressOf, resolve } from './address';
import type { Passage, Run, Selection } from './types';

/** Opaque: read it with the functions below. */
export type Marks = ReadonlySet<string>;

/** A run and its category; "" when the passage declares none. */
export interface Group {
  run: Run;
  category: string;
}

// Names of categories contain no colon.
const markOf = (choice: number, category: string) => `${choice}:${category}`;
const choiceOf = (mark: string) => Number(mark.slice(0, mark.indexOf(':')));

/** Without declared categories there is one implicit category, never stored. */
const categoriesOf = ({ categories }: Passage) => (categories.length ? categories : ['']);

export function normalize(passage: Passage, stored: unknown): Selection[] {
  return encode(passage, decode(passage, stored));
}

export function decode(passage: Passage, stored: unknown): Marks {
  return toMarks(passage, resolveRecords(passage, checkCategories(passage, readRecords(stored))));
}

export function encode(passage: Passage, marks: Marks): Selection[] {
  return writeRecords(passage, groupMarks(passage, marks));
}

// --- The stages of normalize ---

/** 1. Shape: anything -> records with a string span. */
export function readRecords(stored: unknown): { span: string; category?: unknown }[] {
  return Array.isArray(stored) ? stored.filter(record => typeof record?.span === 'string') : [];
}

/** 2. Categories: drop undeclared ones; ignore them when none are declared. */
export function checkCategories(
  { categories }: Passage, records: { span: string; category?: unknown }[],
): { span: string; category: string }[] {
  if (!categories.length) return records.map(({ span }) => ({ span, category: '' }));
  return records.flatMap(({ span, category }) =>
    (typeof category === 'string' && categories.includes(category) ? [{ span, category }] : []));
}

/** 3. Addresses: drop what does not resolve. */
export function resolveRecords(passage: Passage, records: { span: string; category: string }[]): Group[] {
  return records.flatMap(({ span, category }) => {
    const run = resolve(passage, span);
    return run ? [{ run, category }] : [];
  });
}

/** 4. Choices: drop runs that cover part of a choice; duplicates and overlaps collapse. */
export function toMarks({ choices }: Passage, groups: Group[]): Marks {
  return new Set(groups.flatMap(({ run, category }) => {
    const from = choices.findIndex(choice => choice.first === run.first);
    const to = choices.findIndex(choice => choice.last === run.last);
    return from < 0 || to < 0 ? [] : range(from, to).map(choice => markOf(choice, category));
  }));
}

/** 5. Grouping: pick="piece" merges neighbours on a line; otherwise one run per choice. */
export function groupMarks(passage: Passage, marks: Marks): Group[] {
  return categoriesOf(passage).flatMap(category => {
    const groups: Group[] = [];
    passage.choices.forEach(({ first, last }, choice) => {
      if (!marks.has(markOf(choice, category))) return;
      const previous = groups[groups.length - 1];
      if (previous && continues(passage, previous.run, first)) previous.run.last = last;
      else groups.push({ run: { first, last }, category });
    });
    return groups;
  });
}

function continues({ pick, pieces, text }: Passage, { last }: Run, next: number): boolean {
  return pick === 'piece' && next === last + 1
    // Blocks are separated by line breaks too.
    && !text.slice(pieces[last].end, pieces[next].start).includes('\n');
}

/** 6. Writing: canonical addresses, in passage order. */
export function writeRecords(passage: Passage, groups: Group[]): Selection[] {
  return inOrder(passage, groups).map(({ run, category }) => ({
    span: addressOf(passage, run),
    ...(passage.categories.length && { category }),
  }));
}

function inOrder(passage: Passage, groups: Group[]): Group[] {
  const rank = ({ category }: Group) => passage.categories.indexOf(category);
  return [...groups].sort((a, b) => a.run.first - b.run.first || rank(a) - rank(b));
}

/** Integers from `from` through `to`; none if `to` is less. */
function range(from: number, to: number): number[] {
  return Array.from({ length: Math.max(to - from + 1, 0) }, (_, i) => from + i);
}

// --- Reading marks ---

/** Null if not selected. If several are stored, the first in declared order. */
export function categoryOf(passage: Passage, marks: Marks, choice: number): string | null {
  return categoriesOf(passage).find(category => marks.has(markOf(choice, category))) ?? null;
}

/** In the given category, or in any. */
export function isSelected(marks: Marks, choice: number, category?: string): boolean {
  return category === undefined
    ? [...marks].some(mark => choiceOf(mark) === choice)
    : marks.has(markOf(choice, category));
}

/** Selected choices. */
export function count(marks: Marks): number {
  return new Set([...marks].map(choiceOf)).size;
}

/** One range of the display text per record of encode(). */
export function ranges(passage: Passage, marks: Marks): { offset: number; length: number; category?: string }[] {
  return inOrder(passage, groupMarks(passage, marks)).map(({ run, category }) => {
    const { start } = passage.choices.find(choice => choice.first === run.first)!;
    const { end } = passage.choices.find(choice => choice.last === run.last)!;
    return { offset: start, length: end - start, ...(passage.categories.length && { category }) };
  });
}

/** The text of each of ranges(). */
export function texts(passage: Passage, marks: Marks): string[] {
  return ranges(passage, marks).map(({ offset, length }) => passage.text.slice(offset, offset + length));
}

// --- Editing ---

/**
 * The one editing operation. Every choice between `from` and `to`, inclusive
 * and in either order, ends with exactly the category `value` ("" when none
 * are declared), or with none if `value` is null.
 */
export function setRange(passage: Passage, marks: Marks, from: number, to: number, value: string | null): Marks {
  // Marks must stay over what the passage has.
  if (value !== null && !categoriesOf(passage).includes(value)) return marks;
  if (!Number.isInteger(from) || !Number.isInteger(to)) return marks;
  const changed = range(Math.max(Math.min(from, to), 0), Math.min(Math.max(from, to), passage.choices.length - 1));
  return new Set([
    ...[...marks].filter(mark => !changed.includes(choiceOf(mark))),
    ...(value === null ? [] : changed.map(choice => markOf(choice, value))),
  ]);
}
