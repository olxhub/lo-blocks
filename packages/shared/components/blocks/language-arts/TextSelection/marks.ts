// packages/shared/components/blocks/language-arts/TextSelection/marks.ts
//
// The learner's answer, in its two forms, and the conversion between them.
//
//   Selections  The stored form (the `selections` field): a list of records,
//               each naming a run of text by its address (address.ts).
//   Marks       The form in memory: a set of (choice, category) pairs.
//
// For the passage "Learners forget new words quickly." with pick="piece",
// when the learner has selected "Learners", "words" and "quickly":
//
//   selections  [{ span: 'Learners' }, { span: 'words quickly' }]
//   marks       choices 0, 3 and 4
//
// With categories="noun,verb" and "forget" marked as a verb:
//
//   selections  [{ span: 'forget', category: 'verb' }]
//   marks       (choice 1, verb)
//
// Why two forms. Selections name words, so they survive edits to the passage
// and can be read in a log; but "is this choice selected?" and "toggle this
// choice" are awkward questions to ask of a list of runs. Marks make those
// trivial. Only selections are ever stored. Marks are derived at each render.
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
import { choiceIndices, choicesBetween, findChoice } from './indices';
import {
  NO_CATEGORY, type ChoiceIndex, type Passage, type PieceIndex, type Run, type Selection,
  type TextRange,
} from './types';

/**
 * The answer in memory. Opaque: other modules read it with the functions in
 * this file and change it with setRange().
 */
export type Marks = ReadonlySet<string>;

/** A run of pieces that is selected, and in which category. */
type CategorizedRun = { run: Run; category: string };

// One mark, as a string so that marks can be a Set: "3:verb", or "3:" with no
// category. A category's name cannot contain a colon (authoring.ts checks).
const markOf = (choiceIndex: ChoiceIndex, category: string) => `${choiceIndex}:${category}`;
// The cast is safe: markOf() wrote the number from a ChoiceIndex.
const choiceIndexOf = (mark: string) => Number(mark.slice(0, mark.indexOf(':'))) as ChoiceIndex;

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

/** 3. Addresses. Turns each `span` into a run, and drops those that do not resolve. */
function resolveRecords(passage: Passage, records: { span: string; category: string }[]): CategorizedRun[] {
  return records.flatMap(({ span, category }) => {
    const run = resolveAddress(passage, span);
    return run ? [{ run, category }] : [];
  });
}

/**
 * 4. Choices. Marks every choice in each run. A run that starts or ends in
 * the middle of a choice is dropped whole: half a choice cannot be selected.
 * Duplicates and overlapping runs collapse, since marks are a set.
 *
 * Exported for grading.correctMarks(), which builds marks from the key.
 */
export function toMarks(passage: Passage, runs: CategorizedRun[]): Marks {
  return new Set(runs.flatMap(({ run, category }) => {
    const ends = choiceEndsOf(passage, run);
    if (!ends) return [];
    return choicesBetween(passage.choices, ends.from, ends.to)
      .map(choiceIndex => markOf(choiceIndex, category));
  }));
}

/**
 * The choice that starts with the first piece of the run, and the one that
 * ends with its last. Null if either is missing.
 */
function choiceEndsOf(
  { choices }: Passage, run: Run,
): { from: ChoiceIndex; to: ChoiceIndex } | null {
  const from = findChoice(choices, choice => choice.first === run.first);
  const to = findChoice(choices, choice => choice.last === run.last);
  return from === null || to === null ? null : { from, to };
}

/**
 * 5. Grouping. Marks back to runs, per category. With pick="piece", selected
 * words next to each other on a line are one run ("words quickly"). With any
 * other pick=, each selected choice is its own run.
 */
function groupMarks(passage: Passage, marks: Marks): CategorizedRun[] {
  return [NO_CATEGORY, ...passage.categories].flatMap(category => {
    const runs: CategorizedRun[] = [];
    choiceIndices(passage.choices).forEach(choiceIndex => {
      if (!marks.has(markOf(choiceIndex, category))) return;
      const { first, last } = passage.choices[choiceIndex];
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

/** Whether the piece `next` continues the run: the next word, on the same line. */
function extendsRun({ pick, pieces, text }: Passage, { last }: Run, next: PieceIndex): boolean {
  return pick === 'piece' && next === last + 1
    // Also false across blocks, which "\n\n" separates in the display text.
    && !text.slice(pieces[last].end, pieces[next].start).includes('\n');
}

/** 6. Writing. One record per run, in passage order, each with its canonical address. */
function writeRecords(passage: Passage, runs: CategorizedRun[]): Selection[] {
  return inOrder(passage, runs).map(({ run, category }) => ({
    span: addressOf(passage, run),
    ...(passage.categories.length && { category }),
  }));
}

/** By position in the passage; at the same position, by declared order of category. */
function inOrder(passage: Passage, runs: CategorizedRun[]): CategorizedRun[] {
  const rank = ({ category }: CategorizedRun) => passage.categories.indexOf(category);
  return [...runs].sort((a, b) => a.run.first - b.run.first || rank(a) - rank(b));
}

// --- Reading marks ---

/**
 * The category a choice is selected in, or null if it is not selected. If it
 * is in several, the first in declared order.
 */
export function categoryOf(passage: Passage, marks: Marks, choiceIndex: ChoiceIndex): string | null {
  return categoriesOf(passage).find(category => marks.has(markOf(choiceIndex, category))) ?? null;
}

/** Whether a choice is selected: in `category` if one is given, otherwise in any. */
export function isSelected(marks: Marks, choiceIndex: ChoiceIndex, category?: string): boolean {
  return category === undefined
    ? [...marks].some(mark => choiceIndexOf(mark) === choiceIndex)
    : marks.has(markOf(choiceIndex, category));
}

/** How many choices are selected. One in two categories counts once. */
export function countSelected(marks: Marks): number {
  return new Set([...marks].map(choiceIndexOf)).size;
}

/**
 * One selected run, in the form the renderer draws: its range of the display
 * text, the text itself, and its first and last choices (`from`, `to`).
 * `category` is NO_CATEGORY when the passage declares none.
 */
export interface SelectedRange extends TextRange {
  from: ChoiceIndex;
  to: ChoiceIndex;
  text: string;
  category: string;
}

/** The selected runs. One for each record that encode() would write, in the same order. */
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
 * The one editing operation: a click, a drag and a keyboard toggle all end
 * here. Afterwards, every choice from `from` through `to` (inclusive, in
 * either order) is selected in `category` and no other, or, if `category` is
 * null, is not selected. Pass NO_CATEGORY when the passage declares none.
 *
 *   setRange(passage, marks, 3, 4, NO_CATEGORY)   select "words" and "quickly"
 *   setRange(passage, marks, 3, 3, null)          clear "words"
 *
 * Indices outside the passage are clamped to it.
 */
export function setRange(
  passage: Passage, marks: Marks, from: ChoiceIndex, to: ChoiceIndex, category: string | null,
): Marks {
  // A category that the passage does not declare changes nothing.
  if (category !== null && !categoriesOf(passage).includes(category)) return marks;
  // An index can come from the page (useGesture.ts), so it is checked.
  if (!Number.isInteger(from) || !Number.isInteger(to)) return marks;
  const changed = choicesBetween(passage.choices, from, to);
  return new Set([
    ...[...marks].filter(mark => !changed.includes(choiceIndexOf(mark))),
    ...(category === null ? [] : changed.map(choiceIndex => markOf(choiceIndex, category))),
  ]);
}
