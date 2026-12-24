// packages/shared/components/blocks/language-arts/TextSelection/marks.ts
//
// The learner's answer, in its two forms, and the conversion between them.
//
//   Selections  The stored form (the `selections` field): a list of records,
//               each naming a token span by its address (address.ts).
//   Marks       The form in memory: a set of (selectable span, category) pairs.
//
// For the passage "Learners forget new words quickly." with pick="piece",
// when the learner has selected "Learners", "words" and "quickly":
//
//   selections  [{ span: 'Learners' }, { span: 'words quickly' }]
//   marks       selectable spans 0, 3 and 4
//
// With categories="noun,verb" and "forget" marked as a verb:
//
//   selections  [{ span: 'forget', category: 'verb' }]
//   marks       (selectable span 1, verb)
//
// Why two forms. Selections name words, so they survive edits to the passage
// and can be read in a log; but "is this selectable span selected?" and
// "toggle this selectable span" are awkward questions to ask of a list of
// token spans. Marks make those trivial. Only selections are ever stored.
// Marks are derived at each render.
//
// Stored values are not trusted. They may be from an older version of the
// passage, from another version of this block, or malformed. So:
//
//   decode     any stored value -> marks the passage supports
//   encode     marks -> the one canonical list of selections for them
//   normalize  decode, then encode
//
// A record is kept whole or dropped whole: a record whose words are gone is
// dropped, never matched to something similar. Nothing here throws.
// normalize() is idempotent, and decode(encode(marks)) gives back the same
// marks.

import { addressOf, resolveAddress } from './address';
import { findSelectable, selectableIndices, selectablesBetween } from './indices';
import {
  NO_CATEGORY, type Passage, type SelectableIndex, type Selection, type TextRange,
  type TokenIndex, type TokenSpan,
} from './types';

/**
 * The answer in memory. Opaque: other modules read it with the functions in
 * this file and change it with setRange().
 */
export type Marks = ReadonlySet<string>;

/** A token span that is selected, and in which category. */
type CategorizedSpan = { tokenSpan: TokenSpan; category: string };

// One mark, as a string so that marks can be a Set: "3:verb", or "3:" with no
// category. A category's name cannot contain a colon (authoring.ts checks).
const markOf = (selectableIndex: SelectableIndex, category: string) =>
  `${selectableIndex}:${category}`;
// The cast is safe: markOf() wrote the number from a SelectableIndex.
const selectableIndexOf = (mark: string) =>
  Number(mark.slice(0, mark.indexOf(':'))) as SelectableIndex;

/** The categories a mark may have. With none declared, only NO_CATEGORY. */
const categoriesOf = ({ categories }: Passage) => (categories.length ? categories : [NO_CATEGORY]);

/** Any stored value, as the canonical value this block would write for it. */
export const normalize = (passage: Passage, stored: unknown): Selection[] =>
  encode(passage, decode(passage, stored));

/** Any stored value, as marks. What the passage does not support is left out. */
export const decode = (passage: Passage, stored: unknown): Marks =>
  toMarks(passage, resolveRecords(passage, checkCategories(passage, readRecords(stored))));

/** Marks, as the value to store. */
export const encode = (passage: Passage, marks: Marks): Selection[] =>
  writeRecords(passage, groupMarks(passage, marks));

// --- The six stages of normalize, in order ---

/** 1. Shape. Keeps the records that have a string `span`; anything else is dropped. */
function readRecords(stored: unknown): { span: string; category?: unknown }[] {
  return Array.isArray(stored) ? stored.filter(record => typeof record?.span === 'string') : [];
}

/**
 * 2. Categories. Drops a record whose category the passage does not declare.
 * If the passage declares none, every record is kept and its category ignored.
 */
function checkCategories(
  { categories }: Passage, records: { span: string; category?: unknown }[],
): { span: string; category: string }[] {
  if (!categories.length) return records.map(({ span }) => ({ span, category: NO_CATEGORY }));
  return records.flatMap(({ span, category }) =>
    (typeof category === 'string' && categories.includes(category) ? [{ span, category }] : []));
}

/** 3. Addresses. Turns each `span` into a token span, and drops those that do not resolve. */
function resolveRecords(
  passage: Passage, records: { span: string; category: string }[],
): CategorizedSpan[] {
  return records.flatMap(({ span, category }) => {
    const tokenSpan = resolveAddress(passage, span);
    return tokenSpan ? [{ tokenSpan, category }] : [];
  });
}

/**
 * 4. Selectable spans. Marks every selectable span in each token span. A
 * token span that starts or ends in the middle of a selectable span is dropped
 * whole: half a selectable span cannot be selected. Duplicates and overlapping
 * token spans collapse, since marks are a set.
 *
 * Exported for grading.correctMarks(), which builds marks from the key.
 */
export function toMarks(passage: Passage, spans: CategorizedSpan[]): Marks {
  return new Set(spans.flatMap(({ tokenSpan, category }) => {
    const ends = selectableEndsOf(passage, tokenSpan);
    if (!ends) return [];
    return selectablesBetween(passage.selectables, ends.from, ends.to)
      .map(selectableIndex => markOf(selectableIndex, category));
  }));
}

/**
 * The selectable span that starts with the first token of the token span, and
 * the one that ends with its last. Null if either is missing.
 */
function selectableEndsOf(
  { selectables }: Passage, tokenSpan: TokenSpan,
): { from: SelectableIndex; to: SelectableIndex } | null {
  const from = findSelectable(selectables, selectable => selectable.first === tokenSpan.first);
  const to = findSelectable(selectables, selectable => selectable.last === tokenSpan.last);
  return from === null || to === null ? null : { from, to };
}

/**
 * 5. Grouping. Marks back to token spans, per category. With pick="piece",
 * selected words next to each other on a line are one token span ("words
 * quickly"). With any other pick=, each selected selectable span is its own
 * token span.
 */
function groupMarks(passage: Passage, marks: Marks): CategorizedSpan[] {
  return [NO_CATEGORY, ...passage.categories].flatMap(category => {
    const spans: CategorizedSpan[] = [];
    selectableIndices(passage.selectables).forEach(selectableIndex => {
      if (!marks.has(markOf(selectableIndex, category))) return;
      const { first, last } = passage.selectables[selectableIndex];
      const previous = spans[spans.length - 1];
      if (previous && extendsSpan(passage, previous.tokenSpan, first)) {
        previous.tokenSpan.last = last;
      } else {
        spans.push({ tokenSpan: { first, last }, category });
      }
    });
    return spans;
  });
}

/** Whether the token `next` continues the token span: the next word, on the same line. */
function extendsSpan(
  { pick, tokens, text }: Passage, { last }: TokenSpan, next: TokenIndex,
): boolean {
  // pick="piece" is the author's word for one token per click.
  return pick === 'piece' && next === last + 1
    // Also false across text blocks, which "\n\n" separates in the display text.
    && !text.slice(tokens[last].end, tokens[next].start).includes('\n');
}

/** 6. Writing. One record per token span, in passage order, each with its canonical address. */
function writeRecords(passage: Passage, spans: CategorizedSpan[]): Selection[] {
  return inOrder(passage, spans).map(({ tokenSpan, category }) => ({
    span: addressOf(passage, tokenSpan),
    ...(passage.categories.length && { category }),
  }));
}

/** By position in the passage; at the same position, by declared order of category. */
function inOrder(passage: Passage, spans: CategorizedSpan[]): CategorizedSpan[] {
  const rank = ({ category }: CategorizedSpan) => passage.categories.indexOf(category);
  return [...spans].sort((a, b) => a.tokenSpan.first - b.tokenSpan.first || rank(a) - rank(b));
}

// --- Reading marks ---

/**
 * The category a selectable span is selected in, or null if it is not
 * selected. If it is in several, the first in declared order.
 */
export function categoryOf(
  passage: Passage, marks: Marks, selectableIndex: SelectableIndex,
): string | null {
  return categoriesOf(passage).find(category => marks.has(markOf(selectableIndex, category))) ?? null;
}

/** Whether a selectable span is selected: in `category` if one is given, otherwise in any. */
export function isSelected(
  marks: Marks, selectableIndex: SelectableIndex, category?: string,
): boolean {
  return category === undefined
    ? [...marks].some(mark => selectableIndexOf(mark) === selectableIndex)
    : marks.has(markOf(selectableIndex, category));
}

/** How many selectable spans are selected. One in two categories counts once. */
export function countSelected(marks: Marks): number {
  return new Set([...marks].map(selectableIndexOf)).size;
}

/**
 * One selected token span, in the form the renderer draws: its range of the
 * display text, the text itself, and its first and last selectable spans
 * (`from`, `to`).
 * `category` is NO_CATEGORY when the passage declares none.
 */
export interface SelectedRange extends TextRange {
  from: SelectableIndex;
  to: SelectableIndex;
  text: string;
  category: string;
}

/** The selected token spans. One for each record that encode() would write, in the same order. */
export function selectedRanges(passage: Passage, marks: Marks): SelectedRange[] {
  const { selectables, text } = passage;
  return inOrder(passage, groupMarks(passage, marks)).map(({ tokenSpan, category }) => {
    // Never null: groupMarks() makes its token spans of selectable spans.
    const { from, to } = selectableEndsOf(passage, tokenSpan)!;
    const { start } = selectables[from];
    const { end } = selectables[to];
    return { from, to, start, end, text: text.slice(start, end), category };
  });
}

// --- Editing ---

/**
 * The one editing operation: a click, a drag and a keyboard toggle all end
 * here. Afterwards, every selectable span from `from` through `to` (inclusive,
 * in either order) is selected in `category` and no other, or, if `category`
 * is null, is not selected. Pass NO_CATEGORY when the passage declares none.
 *
 *   setRange(passage, marks, 3, 4, NO_CATEGORY)   select "words" and "quickly"
 *   setRange(passage, marks, 3, 3, null)          clear "words"
 *
 * Indices outside the passage are clamped to it.
 */
export function setRange(
  passage: Passage, marks: Marks, from: SelectableIndex, to: SelectableIndex, category: string | null,
): Marks {
  // A category that the passage does not declare changes nothing.
  if (category !== null && !categoriesOf(passage).includes(category)) return marks;
  // An index can come from the page (useGesture.ts), so it is checked.
  if (!Number.isInteger(from) || !Number.isInteger(to)) return marks;
  const changed = selectablesBetween(passage.selectables, from, to);
  return new Set([
    ...[...marks].filter(mark => !changed.includes(selectableIndexOf(mark))),
    ...(category === null ? [] : changed.map(selectableIndex => markOf(selectableIndex, category))),
  ]);
}
