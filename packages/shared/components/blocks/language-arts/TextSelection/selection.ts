// packages/shared/components/blocks/language-arts/TextSelection/selection.ts
//
// One learner's answer to one TextSelectionInput: its two representations,
// the conversions between them, and the one function that changes an answer.
// (Terms: model.ts.)
//
//   Spans   The stored representation: a list with one entry for each
//           selected token span. Each entry holds the IDs of where the token
//           span begins and ends (ids.ts), and the token span's category.
//   Marks   The representation in memory: a set of (selectable span index,
//           category) pairs. The React components and the graders use Marks.
//
// For the display text "Learners forget new words quickly." with pick="piece",
// when the learner has selected "Learners", "words" and "quickly":
//
//   spans   [{ first: '#Learners', last: '#Learners' },
//            { first: '#words', last: '#quickly' }]
//   marks   selectable spans 0, 3 and 4
//
// With categories="noun,verb" and "forget" marked as a verb:
//
//   spans   [{ first: '#forget', last: '#forget', category: 'verb' }]
//   marks   (selectable span 1, verb)
//
// Why two forms. A list of spans can be read in a log, where indices could
// not; but "is this selectable span selected?" and "toggle this selectable
// span" are awkward questions to ask of it. Marks make those trivial. Only
// spans are ever stored. Marks are derived at each render.
//
// Most of this file deals with the list of spans alone. The last section,
// "The stored answer", has the object that is stored around the list, and
// decides whether a stored answer still applies to the passage at all.
//
// Stored spans are not trusted. The author may have changed the answer key,
// pick= or categories=, or the value may be malformed. So:
//
//   decode     any value -> marks the passage supports
//   encode     marks -> the one canonical list of spans for them
//   normalize  decode, then encode
//
// A stored span is kept whole or dropped whole. One whose IDs are not in the
// passage is dropped, never matched to something similar. Nothing here throws.
// normalize() is idempotent, and decode(encode(marks)) gives back the same
// marks.

import { z } from 'zod';
import { epochOf } from '@/lib/crdt/docText';
import { idsOf, resolveIds } from './ids';
import {
  findSelectableSpan, NO_CATEGORY, selectableSpanIndices, selectableSpansBetween, type Passage,
  type SelectableSpanIndex, type StoredSelection, type StoredSpan, type DisplayTextRange, type TokenIndex,
  type TokenSpan,
} from './model';

/**
 * The answer in memory. Opaque: other modules read it with the functions in
 * this file and change it with setRange().
 */
export type LearnerSelection = ReadonlySet<string>;

/** A token span that is selected, and in which category. */
type CategorizedSpan = { tokenSpan: TokenSpan; category: string };

// One mark, as a string so that marks can be a Set: "3:verb", or "3:" with no
// category. A category's name cannot contain a colon (authoring.ts checks).
const memberOf = (selectableSpanIndex: SelectableSpanIndex, category: string) =>
  `${selectableSpanIndex}:${category}`;
// The cast is safe: memberOf() wrote the number from a SelectableSpanIndex.
const selectableSpanIndexOf = (member: string) =>
  Number(member.slice(0, member.indexOf(':'))) as SelectableSpanIndex;

/** The categories a mark may have. With none declared, only NO_CATEGORY. */
const categoriesOf = ({ categories }: Passage) => (categories.length ? categories : [NO_CATEGORY]);

/** Any list of spans, as the canonical list this block would write for it. */
export const normalize = (passage: Passage, spans: unknown): StoredSpan[] =>
  encode(passage, decode(passage, spans));

/** Any list of spans, as marks. What the passage does not support is left out. */
export const decode = (passage: Passage, spans: unknown): LearnerSelection =>
  toLearnerSelection(passage, resolveSpans(passage, checkCategories(passage, untrustedSpansSchema.parse(spans))));

/** Marks, as the list of spans to store. */
export const encode = (passage: Passage, selection: LearnerSelection): StoredSpan[] =>
  writeSpans(passage, toCategorizedSpans(passage, selection));

// --- The six stages of normalize, in order ---

/**
 * A stored span, with plain strings where StoredSpan (model.ts) has IDs: what
 * is in storage may not be the ID of anything in this passage.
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
 * 1. Shape. Accepts any value. An entry that is not a stored span is dropped,
 * and a value that is not a list is read as an empty one.
 */
export const untrustedSpansSchema = z.array(untrustedSpanSchema.nullable().catch(null))
  .transform(spans => spans.filter(span => span !== null))
  .catch([]);

/**
 * 2. Categories. Drops a span whose category the passage does not declare. If
 * the passage declares none, every span is kept and its category ignored.
 */
function checkCategories(
  { categories }: Passage, spans: UntrustedSpan[],
): (UntrustedSpan & { category: string })[] {
  if (!categories.length) return spans.map(span => ({ ...span, category: NO_CATEGORY }));
  return spans.flatMap(span => {
    const { category } = span;
    return category !== undefined && categories.includes(category) ? [{ ...span, category }] : [];
  });
}

/** 3. IDs. Finds the token span that each refers to, and drops those that refer to none. */
function resolveSpans(
  passage: Passage, spans: (UntrustedSpan & { category: string })[],
): CategorizedSpan[] {
  return spans.flatMap(span => {
    const tokenSpan = resolveIds(passage, span);
    return tokenSpan ? [{ tokenSpan, category: span.category }] : [];
  });
}

/**
 * 4. Selectable spans. Marks every selectable span in each token span. A
 * token span that starts or ends in the middle of a selectable span is dropped
 * whole: half a selectable span cannot be selected. Duplicates and overlapping
 * token spans collapse, since marks are a set.
 *
 * Exported for grading.correctSelection(), which builds marks from the key.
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
 * The selectable span that starts with the first token of the token span, and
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
 * 5. Grouping. Marks back to token spans, per category. With pick="piece",
 * selected tokens next to each other on a line are one token span ("words
 * quickly"). With any other pick=, each selected selectable span is its own
 * token span.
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

/** Whether the token `next` continues the token span: the next token, on the same line. */
function extendsSpan(
  { pick, tokens, displayText }: Passage, { last }: TokenSpan, next: TokenIndex,
): boolean {
  // pick="piece" is the author's word for one token per click.
  return pick === 'piece' && next === last + 1
    // Also false across text blocks, which "\n\n" separates in the display text.
    && !displayText.slice(tokens[last].end, tokens[next].start).includes('\n');
}

/** 6. Writing. One stored span per token span, in passage order, each with its IDs. */
function writeSpans(passage: Passage, spans: CategorizedSpan[]): StoredSpan[] {
  return inOrder(passage, spans).map(({ tokenSpan, category }) => ({
    ...idsOf(passage, tokenSpan),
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
  passage: Passage, selection: LearnerSelection, selectableSpanIndex: SelectableSpanIndex,
): string | null {
  return categoriesOf(passage).find(category => selection.has(memberOf(selectableSpanIndex, category))) ?? null;
}

/** Whether a selectable span is selected: in `category` if one is given, otherwise in any. */
export function isSelected(
  selection: LearnerSelection, selectableSpanIndex: SelectableSpanIndex, category?: string,
): boolean {
  return category === undefined
    ? [...selection].some(mark => selectableSpanIndexOf(mark) === selectableSpanIndex)
    : selection.has(memberOf(selectableSpanIndex, category));
}

/** How many selectable spans are selected. One in two categories counts once. */
export function countSelected(selection: LearnerSelection): number {
  return new Set([...selection].map(selectableSpanIndexOf)).size;
}

/**
 * One selected token span, in the form the renderer draws: its range of the
 * display text, the text itself, and its first and last selectable spans
 * (`from`, `to`).
 * `category` is NO_CATEGORY when the passage declares none.
 */
export interface SelectedRange extends DisplayTextRange {
  from: SelectableSpanIndex;
  to: SelectableSpanIndex;
  text: string;
  category: string;
}

/** The selected token spans. One for each stored span that encode() would write, in the same order. */
export function selectedRanges(passage: Passage, selection: LearnerSelection): SelectedRange[] {
  const { selectableSpans, displayText } = passage;
  return inOrder(passage, toCategorizedSpans(passage, selection)).map(({ tokenSpan, category }) => {
    // Never null: toCategorizedSpans() makes its token spans of selectable spans.
    const { from, to } = selectableEndsOf(passage, tokenSpan)!;
    const { start } = selectableSpans[from];
    const { end } = selectableSpans[to];
    return { from, to, start, end, text: displayText.slice(start, end), category };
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
  passage: Passage, selection: LearnerSelection, from: SelectableSpanIndex, to: SelectableSpanIndex, category: string | null,
): LearnerSelection {
  // A category that the passage does not declare changes nothing.
  if (category !== null && !categoriesOf(passage).includes(category)) return selection;
  // An index can come from the page (useDragSelection.ts), so it is checked.
  if (!Number.isInteger(from) || !Number.isInteger(to)) return selection;
  const changed = selectableSpansBetween(passage.selectableSpans, from, to);
  return new Set([
    ...[...selection].filter(mark => !changed.includes(selectableSpanIndexOf(mark))),
    ...(category === null ? [] : changed.map(selectableSpanIndex => memberOf(selectableSpanIndex, category))),
  ]);
}

// --- The stored answer ---
//
// The value of the field `selection`: the learner's answer as it is stored.
//
//   { spans: [{ first: '#words', last: '#quickly' }], fingerprint: '79c605b3' }
//
// `spans` says what is selected (ids.ts, and above), and `fingerprint` which
// text it was selected in. They are one value, so one write records an answer
// and the two cannot disagree.
//
// The passage can change after an answer is stored: an author edits it, it is
// shown in another language, or, with target=, the learner edits their own
// text. migrate() below decides what an old answer means on the new text.
//
// The fingerprint records which text the answer was made on. The rule in use
// today does not read it; the other rule below does. It is stored so that any
// rule, and an analyst, can tell that the text has changed.


/** What storage may hold. Anything of another shape is read as no answer. */
const untrustedSelectionSchema = z.object({
  spans: untrustedSpansSchema,
  fingerprint: z.string(),
});

/**
 * A short hash of the passage's display text.
 *
 * This is the platform's FNV-1a, 32 bits in hex. It is synchronous and gives
 * the same result in every browser and session. Two different texts get the
 * same hash with a chance of 1 in 2^32; an answer made on one would then be
 * read on the other.
 */
export const fingerprintOf = ({ displayText }: Passage): string => epochOf(displayText);

// --- Migration: what a stored answer means on a passage that has changed ---
//
// We do not yet know the right rule, and want to experiment. So there is more
// than one rule here, and a constant that picks one. Keeping two alive is
// deliberate: it keeps the code honest that the rule can be swapped, where a
// single rule would soon be assumed everywhere.
//
// A rule gets the passage as it is now and the stored answer, and returns the
// spans that still apply. readStored() normalizes what it returns, which drops
// every span with an ID that the passage does not have. A rule must be pure:
// reading never writes, so the stored answer is left as it was.

type MigrationRule = (
  passage: Passage, stored: { spans: UntrustedSpan[]; fingerprint: string },
) => UntrustedSpan[];

export const MIGRATION_RULES = {
  /**
   * Keep a span while both of its IDs still refer to something.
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
   * by an assigned ID (ids.ts) have neither fault, which is one reason for an
   * author to assign IDs.
   */
  keepWhileIdsExist: (_passage, { spans }) => spans,

  /**
   * Keep the answer only on exactly the text it was made on, by its
   * fingerprint. Never wrong about which words are selected, but an author's
   * typo fix, a change of language or one keystroke in a learner's draft
   * empties the answer.
   */
  exactTextOnly: (passage, { spans, fingerprint }) =>
    (fingerprint === fingerprintOf(passage) ? spans : []),
} satisfies Record<string, MigrationRule>;

/**
 * The rule in use, for authored passages and for a learner's own text alike.
 * To experiment, change this line, or add a rule above: for example one that
 * keeps spans with assigned IDs always, and those with generated IDs only
 * while the fingerprint matches.
 */
export const migrate: MigrationRule = MIGRATION_RULES.keepWhileIdsExist;

/** Any stored value, as the canonical list of the spans that are selected in this passage. */
export function readStored(passage: Passage, stored: unknown): StoredSpan[] {
  const { data } = untrustedSelectionSchema.safeParse(stored);
  return data ? normalize(passage, migrate(passage, data)) : [];
}

/** The value to store for an answer made on this passage. `spans` come from encode(). */
export const toStored = (passage: Passage, spans: StoredSpan[]): StoredSelection =>
  ({ spans, fingerprint: fingerprintOf(passage) });
