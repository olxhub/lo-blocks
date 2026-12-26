// packages/shared/components/blocks/language-arts/TextSelection/selection.ts
//
// What one learner has selected in one TextSelectionInput: its two
// representations, the conversions between them, and the one function that
// changes it. (Terms: model.ts.)
//
//   StoredSpan[]      The stored representation: one StoredSpan for each
//                     selected TokenSpan. A StoredSpan holds the SpanIds of
//                     where its TokenSpan begins and ends (ids.ts), and the
//                     TokenSpan's Category.
//   LearnerSelection  The representation in memory: a set of
//                     (SelectableSpanIndex, Category) pairs. The React
//                     components and the graders use a LearnerSelection.
//
// For the DisplayText "Learners forget new words quickly." with pick="piece",
// when the learner has selected "Learners", "words" and "quickly":
//
//   StoredSpan[]      [{ first: '#Learners', last: '#Learners' },
//                      { first: '#words', last: '#quickly' }]
//   LearnerSelection  SelectableSpans 0, 3 and 4
//
// With categories="noun,verb" and "forget" selected as a verb:
//
//   StoredSpan[]      [{ first: '#forget', last: '#forget', category: 'verb' }]
//   LearnerSelection  (SelectableSpan 1, verb)
//
// Why two representations. A list of StoredSpans can be read in a log, where
// indices could not; but "is this SelectableSpan selected?" and "toggle this
// SelectableSpan" are awkward questions to ask of a list. A LearnerSelection
// makes those questions trivial. Only StoredSpans are ever stored. The
// LearnerSelection is derived from them at each render.
//
// Most of this file deals with the list of StoredSpans alone. The last
// section, "The StoredSelection", has the object that is stored around the
// list, and decides whether a StoredSelection still applies to the Passage
// at all.
//
// StoredSpans are not trusted. The author may have changed the answer key,
// pick= or categories=, or the value may be malformed. So:
//
//   decode     any value -> the LearnerSelection that the Passage supports
//   encode     LearnerSelection -> the one canonical list of StoredSpans
//   normalize  decode, then encode
//
// A StoredSpan is kept whole or dropped whole. One whose SpanIds are not in the
// Passage is dropped, never matched to something similar. Nothing here throws.
// normalize() is idempotent, and decode(encode(selection)) gives back the
// same LearnerSelection.

import { z } from 'zod';
import { epochOf } from '@/lib/crdt/docText';
import { idsOf, resolveIds } from './ids';
import {
  findSelectableSpan, NO_CATEGORY, selectableSpanIndices, selectableSpansBetween, type Category,
  type DisplayTextRange, type Passage, type SelectableSpanIndex, type StoredSelection,
  type StoredSpan, type TokenIndex, type TokenSpan,
} from './model';

/**
 * What the learner has selected, in memory: a set of (SelectableSpanIndex,
 * Category) pairs. Opaque: other modules read a LearnerSelection with the
 * functions in this file and change it with setRange().
 */
export type LearnerSelection = ReadonlySet<string>;

/** A TokenSpan that is selected, and in which Category. */
type CategorizedSpan = { tokenSpan: TokenSpan; category: Category };

// One member of a LearnerSelection, as a string so that a LearnerSelection can
// be a Set: "3:verb", or "3:" with no Category. A Category's name cannot
// contain a colon (authoring.ts checks).
const memberOf = (selectableSpanIndex: SelectableSpanIndex, category: Category) =>
  `${selectableSpanIndex}:${category}`;
// The cast is safe: memberOf() wrote the number from a SelectableSpanIndex.
const selectableSpanIndexOf = (member: string) =>
  Number(member.slice(0, member.indexOf(':'))) as SelectableSpanIndex;

/** The Categories that the Passage allows. With none declared, only NO_CATEGORY. */
const categoriesOf = ({ categories }: Passage) => (categories.length ? categories : [NO_CATEGORY]);

/** Any list of spans, as the canonical list this block would write for it. */
export const normalize = (passage: Passage, spans: unknown): StoredSpan[] =>
  encode(passage, decode(passage, spans));

/** Any list of spans, as a LearnerSelection. What the Passage does not support is left out. */
export const decode = (passage: Passage, spans: unknown): LearnerSelection =>
  toLearnerSelection(passage, resolveSpans(passage, checkCategories(passage, untrustedSpansSchema.parse(spans))));

/** A LearnerSelection, as the list of StoredSpans to store. */
export const encode = (passage: Passage, selection: LearnerSelection): StoredSpan[] =>
  writeSpans(passage, toCategorizedSpans(passage, selection));

// --- The six stages of normalize, in order ---

/**
 * A StoredSpan, with plain strings where StoredSpan (model.ts) has SpanIds: what
 * is in storage may not be the SpanId of anything in this Passage.
 */
const untrustedSpanSchema = z.object({
  first: z.string(),
  last: z.string(),
  category: z.string().optional(),
});
export type UntrustedSpan = z.infer<typeof untrustedSpanSchema>;

/** The shape of the input's value, which is what a grader receives. */
export const spansSchema = z.array(untrustedSpanSchema);

/**
 * 1. Shape. Accepts any value. An entry that is not a StoredSpan is dropped,
 * and a value that is not a list is read as an empty one.
 */
export const untrustedSpansSchema = z.array(untrustedSpanSchema.nullable().catch(null))
  .transform(spans => spans.filter(span => span !== null))
  .catch([]);

/**
 * 2. Categories. Drops a span whose Category the Passage does not declare. If
 * the Passage declares none, every span is kept and its Category ignored.
 */
function checkCategories(
  { categories }: Passage, spans: UntrustedSpan[],
): (UntrustedSpan & { category: Category })[] {
  if (!categories.length) return spans.map(span => ({ ...span, category: NO_CATEGORY }));
  return spans.flatMap(span => {
    const { category } = span;
    return category !== undefined && categories.includes(category) ? [{ ...span, category }] : [];
  });
}

/** 3. SpanIds. Finds the TokenSpan that each refers to, and drops those that refer to none. */
function resolveSpans(
  passage: Passage, spans: (UntrustedSpan & { category: Category })[],
): CategorizedSpan[] {
  return spans.flatMap(span => {
    const tokenSpan = resolveIds(passage, span);
    return tokenSpan ? [{ tokenSpan, category: span.category }] : [];
  });
}

/**
 * 4. SelectableSpans. Selects every SelectableSpan in each TokenSpan. A
 * TokenSpan that starts or ends in the middle of a SelectableSpan is dropped
 * whole: half a SelectableSpan cannot be selected. Duplicates and overlapping
 * TokenSpans collapse, since a LearnerSelection is a set.
 *
 * Exported for grading.correctSelection(), which builds a LearnerSelection from the answer key.
 */
export function toLearnerSelection(passage: Passage, spans: CategorizedSpan[]): LearnerSelection {
  return new Set(spans.flatMap(({ tokenSpan, category }) => {
    const ends = selectableEndsOf(passage, tokenSpan);
    if (!ends) return [];
    return selectableSpansBetween(passage.selectableSpans, ends.from, ends.to)
      .map(selectableSpanIndex => memberOf(selectableSpanIndex, category));
  }));
}

/**
 * The SelectableSpan that starts with the first Token of the TokenSpan, and
 * the one that ends with its last. Null if either is missing.
 */
function selectableEndsOf(
  { selectableSpans }: Passage, tokenSpan: TokenSpan,
): { from: SelectableSpanIndex; to: SelectableSpanIndex } | null {
  const from = findSelectableSpan(selectableSpans, selectable => selectable.first === tokenSpan.first);
  const to = findSelectableSpan(selectableSpans, selectable => selectable.last === tokenSpan.last);
  return from === null || to === null ? null : { from, to };
}

/**
 * 5. Grouping. A LearnerSelection back to TokenSpans, per Category. With pick="piece",
 * selected Tokens next to each other on a line are one TokenSpan ("words
 * quickly"). With any other pick=, each selected SelectableSpan is its own
 * TokenSpan.
 */
function toCategorizedSpans(passage: Passage, selection: LearnerSelection): CategorizedSpan[] {
  return [NO_CATEGORY, ...passage.categories].flatMap(category => {
    const spans: CategorizedSpan[] = [];
    selectableSpanIndices(passage.selectableSpans).forEach(selectableSpanIndex => {
      if (!selection.has(memberOf(selectableSpanIndex, category))) return;
      const { first, last } = passage.selectableSpans[selectableSpanIndex];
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

/** Whether the Token `next` continues the TokenSpan: the next Token, on the same line. */
function extendsSpan(
  { pick, tokens, displayText }: Passage, { last }: TokenSpan, next: TokenIndex,
): boolean {
  // pick="piece" is the author's word for one Token per click.
  return pick === 'piece' && next === last + 1
    // Also false across TextBlocks, which "\n\n" separates in the DisplayText.
    && !displayText.slice(tokens[last].end, tokens[next].start).includes('\n');
}

/**
 * 6. Writing. One StoredSpan per TokenSpan, in the order of the DisplayText,
 * each with its SpanIds.
 */
function writeSpans(passage: Passage, spans: CategorizedSpan[]): StoredSpan[] {
  return inOrder(passage, spans).map(({ tokenSpan, category }) => ({
    ...idsOf(passage, tokenSpan),
    ...(passage.categories.length && { category }),
  }));
}

/** By position in the DisplayText; at the same position, by declared order of Category. */
function inOrder(passage: Passage, spans: CategorizedSpan[]): CategorizedSpan[] {
  const rank = ({ category }: CategorizedSpan) => passage.categories.indexOf(category);
  return [...spans].sort((a, b) => a.tokenSpan.first - b.tokenSpan.first || rank(a) - rank(b));
}

// --- Reading a LearnerSelection ---

/**
 * The Category a SelectableSpan is selected in, or null if it is not
 * selected. If it is in several, the first in declared order.
 */
export function categoryOf(
  passage: Passage, selection: LearnerSelection, selectableSpanIndex: SelectableSpanIndex,
): string | null {
  return categoriesOf(passage).find(category => selection.has(memberOf(selectableSpanIndex, category))) ?? null;
}

/** Whether a SelectableSpan is selected: in `category` if one is given, otherwise in any. */
export function isSelected(
  selection: LearnerSelection, selectableSpanIndex: SelectableSpanIndex, category?: Category,
): boolean {
  return category === undefined
    ? [...selection].some(mark => selectableSpanIndexOf(mark) === selectableSpanIndex)
    : selection.has(memberOf(selectableSpanIndex, category));
}

/** How many SelectableSpans are selected. One in two Categories counts once. */
export function countSelected(selection: LearnerSelection): number {
  return new Set([...selection].map(selectableSpanIndexOf)).size;
}

/**
 * One selected TokenSpan, in the form the renderer draws: its range of the
 * DisplayText, the text itself, and its first and last SelectableSpans
 * (`from`, `to`).
 * `category` is NO_CATEGORY when the Passage declares none.
 */
export interface SelectedRange extends DisplayTextRange {
  from: SelectableSpanIndex;
  to: SelectableSpanIndex;
  text: string;
  category: Category;
}

/**
 * The selected TokenSpans. One for each StoredSpan that encode() would write,
 * in the same order.
 */
export function selectedRanges(passage: Passage, selection: LearnerSelection): SelectedRange[] {
  const { selectableSpans, displayText } = passage;
  return inOrder(passage, toCategorizedSpans(passage, selection)).map(({ tokenSpan, category }) => {
    // Never null: toCategorizedSpans() makes its TokenSpans of SelectableSpans.
    const { from, to } = selectableEndsOf(passage, tokenSpan)!;
    const { start } = selectableSpans[from];
    const { end } = selectableSpans[to];
    return { from, to, start, end, text: displayText.slice(start, end), category };
  });
}

// --- Editing ---

/**
 * The one editing operation: a click, a drag and a keyboard toggle all end
 * here. Afterwards, every SelectableSpan from `from` through `to` (inclusive,
 * in either order) is selected in `category` and no other, or, if `category`
 * is null, is not selected. Pass NO_CATEGORY when the Passage declares none.
 *
 *   setRange(passage, selection, 3, 4, NO_CATEGORY)   select "words" and "quickly"
 *   setRange(passage, selection, 3, 3, null)          clear "words"
 *
 * Indices outside Passage.selectableSpans are clamped to it.
 */
export function setRange(
  passage: Passage, selection: LearnerSelection, from: SelectableSpanIndex, to: SelectableSpanIndex, category: Category | null,
): LearnerSelection {
  // A Category that the Passage does not declare changes nothing.
  if (category !== null && !categoriesOf(passage).includes(category)) return selection;
  // An index can come from the page (useDragSelection.ts), so it is checked.
  if (!Number.isInteger(from) || !Number.isInteger(to)) return selection;
  const changed = selectableSpansBetween(passage.selectableSpans, from, to);
  return new Set([
    ...[...selection].filter(mark => !changed.includes(selectableSpanIndexOf(mark))),
    ...(category === null ? [] : changed.map(selectableSpanIndex => memberOf(selectableSpanIndex, category))),
  ]);
}

// --- The StoredSelection ---
//
// The value of the field `selection`: what the learner selected, as it is stored.
//
//   { spans: [{ first: '#words', last: '#quickly' }], fingerprint: '79c605b3' }
//
// `spans` says what is selected (ids.ts, and above), and `fingerprint` which
// text it was selected in. They are one value, so one write records both
// and the two cannot disagree.
//
// The Passage can change after a StoredSelection is written: an author edits it, it is
// shown in another language, or, with target=, the learner edits their own
// text. migrate() below decides what an old StoredSelection means on the new DisplayText.
//
// The fingerprint records which DisplayText the StoredSelection was made on.
// The rule in use today does not read the fingerprint; the other rule below
// does. The fingerprint is stored so that any rule, and an analyst, can tell
// that the DisplayText has changed.


/** What storage may hold. Anything of another shape is read as nothing selected. */
const untrustedSelectionSchema = z.object({
  spans: untrustedSpansSchema,
  fingerprint: z.string(),
});

/**
 * A short hash of the Passage's DisplayText.
 *
 * This is the platform's FNV-1a, 32 bits in hex. It is synchronous and gives
 * the same result in every browser and session. Two different texts get the
 * same hash with a chance of 1 in 2^32; a StoredSelection made on one would then be
 * read on the other.
 */
export const fingerprintOf = ({ displayText }: Passage): string => epochOf(displayText);

// --- Migration: what a StoredSelection means on a Passage that has changed ---
//
// We do not yet know the right rule, and want to experiment. So there is more
// than one rule here, and a constant that picks one. Keeping two alive is
// deliberate: it keeps the code honest that the rule can be swapped, where a
// single rule would soon be assumed everywhere.
//
// A rule gets the Passage as it is now and the StoredSelection, and returns the
// spans that still apply. readStored() normalizes what it returns, which drops
// every span with a SpanId that the Passage does not have. A rule must be pure:
// reading never writes, so the StoredSelection is left as it was.

type MigrationRule = (
  passage: Passage, stored: { spans: UntrustedSpan[]; fingerprint: string },
) => UntrustedSpan[];

export const MIGRATION_RULES = {
  /**
   * Keep a span while both of its SpanIds still refer to something.
   *
   * For "Learners" selected in "Learners forget new words quickly."
   * (#Learners):
   *
   *   a word is added: "... new words very quickly."    still selected
   *   the word is changed: "Students forget ..."        dropped
   *   a copy is put before it: "Learners really forget. Learners forget ..."
   *                                  moves to the first "Learners". Wrong, and
   *                                  nothing reports it.
   *
   * A span also grows if words are added between its two ends. Spans stored
   * by an assigned SpanId (ids.ts) have neither fault, which is one reason for an
   * author to assign SpanIds.
   */
  keepWhileIdsExist: (_passage, { spans }) => spans,

  /**
   * Keep the StoredSpans only on exactly the DisplayText they were made on,
   * by the fingerprint. Never wrong about which words are selected, but an author's
   * typo fix, a change of language or one keystroke in a learner's draft
   * leaves nothing selected.
   */
  exactTextOnly: (passage, { spans, fingerprint }) =>
    (fingerprint === fingerprintOf(passage) ? spans : []),
} satisfies Record<string, MigrationRule>;

/**
 * The rule in use, for authored passages and for a learner's own text alike.
 * To experiment, change this line, or add a rule above: for example one that
 * keeps spans with assigned SpanIds always, and those with generated SpanIds only
 * while the fingerprint matches.
 */
export const migrate: MigrationRule = MIGRATION_RULES.keepWhileIdsExist;

/** Any stored value, as the canonical list of the spans that are selected in this Passage. */
export function readStored(passage: Passage, stored: unknown): StoredSpan[] {
  const { data } = untrustedSelectionSchema.safeParse(stored);
  return data ? normalize(passage, migrate(passage, data)) : [];
}

/** The StoredSelection for StoredSpans made on this Passage. `spans` come from encode(). */
export const toStored = (passage: Passage, spans: StoredSpan[]): StoredSelection =>
  ({ spans, fingerprint: fingerprintOf(passage) });
