// packages/shared/components/blocks/language-arts/TextSelection/model.ts
//
// The data types of the four TextSelection blocks, and the small pure
// functions that construct or test values of those types. Nothing in this
// file depends on React or on the lo-blocks platform.
//
// Defined terms. In the comments of every file in this directory, a CamelCase
// word such as DisplayText or SelectableSpan is a type, and the comment on
// that type is the full definition of the term. All of these types are in
// this file, except LearnerSelection (selection.ts).
//
// The list below gives each term with its type and with its value in one
// example. In the example an author wrote this block, and a learner then
// selected "bark" as a verb:
//
//   <TextSelectionInput pick="piece" categories="noun,verb">
//   Select the verb.
//   ---
//   Dogs [bark|sound:verb] *loudly*.
//   </TextSelectionInput>
//
// The terms, in the order in which the block builds them:
//
//   AuthoredSource       string
//     What the author wrote inside the tag: every section, with its markup.
//       'Select the verb.\n---\nDogs [bark|sound:verb] *loudly*.'
//
//   AuthoredSourceRange  { start, end }
//     Some characters of the AuthoredSource: where an error message points.
//     The range of "[bark|sound:verb]":
//       { start: 26, end: 43 }
//
//   SyntaxTree           { prompt, passage, rules, feedback }
//     What the grammar (textSelection.pegjs) returns for one AuthoredSource.
//     Each node has its AuthoredSourceRange in `source`.
//       { prompt: 'Select the verb.',
//         passage: { textBlocks: [{ type: 'paragraph', children: [
//           { type: 'text', value: 'Dogs ', source: { start: 21, end: 26 } },
//           { type: 'key', role: 'required', id: 'sound', category: 'verb',
//             source: { start: 26, end: 43 },
//             children: [{ type: 'text', value: 'bark', source: ... }] },
//           { type: 'text', value: ' ', source: ... },
//           { type: 'emphasis', source: ...,
//             children: [{ type: 'text', value: 'loudly', source: ... }] },
//           { type: 'text', value: '.', source: ... },
//         ] }] },
//         rules: [], feedback: [] }
//
//   DisplayText          string
//     The text that the learner selects in, without its markup. The prompt,
//     the buttons and the other words that the block shows are not part of
//     the DisplayText.
//       'Dogs bark loudly.'
//
//   DisplayTextRange     { start, end }
//     Some characters of the DisplayText. The range of "bark":
//       { start: 5, end: 9 }
//
//   TextBlock            a SyntaxTree node with a DisplayTextRange
//     One paragraph, heading, block quote or list item of the DisplayText.
//     A TextBlock is the SyntaxTree's node with one field added, to it and to
//     every node under it: `display`, the node's DisplayTextRange. The
//     example has one TextBlock, a paragraph:
//       { type: 'paragraph', source: ..., display: { start: 0, end: 17 },
//         children: [
//           { type: 'text', value: 'Dogs ', source: ...,
//             display: { start: 0, end: 5 } },
//           { type: 'key', role: 'required', id: 'sound', category: 'verb',
//             source: ..., display: { start: 5, end: 9 }, children: [...] },
//           ...and the other three nodes, as in the SyntaxTree
//         ] }
//
//   Token                DisplayTextRange & { textBlock, id }
//     One word of the DisplayText. The example has three: "Dogs", "bark" and
//     "loudly". The Token "bark":
//       { start: 5, end: 9, textBlock: 0, id: '#bark' }
//
//   TokenSpan            { first: TokenIndex, last: TokenIndex }
//     One or more neighbouring Tokens. The TokenSpan "bark loudly":
//       { first: 1, last: 2 }
//
//   SelectableSpan       TokenSpan & DisplayTextRange & { role }
//     A TokenSpan that one click selects. With pick="piece" each Token is a
//     SelectableSpan, so the example has three. The SelectableSpan "bark",
//     which has the SelectableSpanIndex 1:
//       { first: 1, last: 1, start: 5, end: 9, role: 'required' }
//
//   KeySpan              TokenSpan & { role, id?, category? }
//     A TokenSpan that the author bracketed for the answer key. The example
//     has one, [bark|sound:verb]:
//       { first: 1, last: 1, role: 'required', id: 'sound', category: 'verb' }
//
//   Category             string
//     A name that a learner gives to a selected SelectableSpan. The OLX
//     attribute categories= declares the names.
//       'noun', 'verb'
//
//   Passage              { displayText, textBlocks, pick, tokens,
//                          selectableSpans, key, categories }
//     The DisplayText with everything above that is made from it.
//
//   Activity             { prompt, passage, rules, feedback }
//     A Passage with its prompt and feedback: everything built from one
//     AuthoredSource.
//
// What the learner selected has two forms:
//
//   LearnerSelection     ReadonlySet<string>
//     The selected SelectableSpans in memory, each with its Category.
//       Set { '1:verb' }
//
//   StoredSelection      { spans: StoredSpan[], fingerprint }
//     The same as the redux field `selection` stores it. A StoredSpan refers
//     to Tokens and KeySpans by SpanId, never by index.
//       { spans: [{ first: 'sound', last: 'sound', category: 'verb' }],
//         fingerprint: 'bcb294a3' }
//
//   SpanId               string
//     Identifies a Token or a named KeySpan in a StoredSpan. A Token's SpanId
//     is generated and begins with "#". A KeySpan's SpanId is the name that
//     the author gave it.
//       '#bark', 'sound'
//
// A range is measured in characters (DisplayTextRange, AuthoredSourceRange).
// A span is measured in Tokens (TokenSpan, SelectableSpan, KeySpan).
//
// The sections of this file, in order: coordinates; the SyntaxTree and the
// functions that walk it; Passage and Activity; tests on ranges and
// TokenSpans; the functions that create indices; the StoredSelection.

import type { Branded } from '@/lib/types/brand';
import { integers } from '@/lib/util';

// --- Coordinates ---

/**
 * The text an author writes inside a <TextSelectionInput> or
 * <SimpleTextSelection> tag, or in the file that the OLX attribute src=
 * names. An AuthoredSource has up to four sections, separated by --- lines:
 * a prompt; the text to select in, with Markdown-like markup and answer-key
 * brackets; feedback rules chosen by the learner's counts; feedback for
 * named KeySpans.
 */
export type AuthoredSource = string;

/**
 * The text that the learner selects in: the second section of an
 * AuthoredSource with its markup removed. The prompt and the other words that
 * the block shows are not part of the DisplayText. TextBlocks are separated
 * by "\n\n", and a line break inside a TextBlock is "\n".
 */
export type DisplayText = string;

// Four kinds of number point into four different things: the DisplayText,
// the AuthoredSource, Passage.tokens and Passage.selectableSpans. A value of one
// kind used as another is always a bug, and at run time nothing tells them
// apart; these types do. SpanId does the same for strings: a SpanId often looks
// like a piece of the DisplayText, and must not be used as text.
//
// Counts, lengths and single offsets are plain numbers. An offset is used
// beside the text it points into, and added to and compared freely; branding
// it would cost a cast at every sum.

declare const RANGE_OF: unique symbol;

/**
 * A range of the DisplayText: half-open, in UTF-16 units, so that
 * `displayText.slice(start, end)` is what it covers.
 *
 * `{ start, end }` may be written wherever one is wanted. Once a value has
 * this type it cannot be passed as an AuthoredSourceRange: the phantom field differs.
 * It is optional and never set, so a range stays plain JSON. A brand would be
 * stricter, and need a cast at each of the many places a range is computed.
 */
export interface DisplayTextRange {
  start: number;
  end: number;
  readonly [RANGE_OF]?: 'display';
}

/**
 * A range of the AuthoredSource, markup included: where a diagnostic
 * points. Same units as a DisplayTextRange and never interchangeable with
 * one: the two texts differ wherever there is markup. Only the grammar
 * measures the AuthoredSource; the rest of the block passes an
 * AuthoredSourceRange on, to a message.
 */
export interface AuthoredSourceRange {
  start: number;
  end: number;
  readonly [RANGE_OF]?: 'source';
}

/**
 * An index into Passage.tokens. A TokenSpan holds two, both inclusive.
 *
 * May index `tokens`, and be compared with another. `first + 1` is a plain
 * number again, rightly: it may be past the end. Not to be had from a number
 * or a SelectableSpanIndex by assignment: the functions under "Indices" below
 * give them out, from the array.
 */
export type TokenIndex = Branded<number, 'TokenIndex'>;

/**
 * An index into Passage.selectableSpans: what a click, a member of a
 * LearnerSelection and an edit name. A range of them is given as `from` and
 * `to` (selection.setRange): both inclusive, in either order.
 *
 * The same number is usually also a valid TokenIndex, of some other Token,
 * which is why the two are types. Given out by the functions under "Indices"
 * below, and read back in the two places where this block wrote one: a
 * LearnerSelection, a data-selectable attribute.
 */
export type SelectableSpanIndex = Branded<number, 'SelectableSpanIndex'>;

/**
 * A string that identifies a TokenSpan of one Passage in a StoredSelection:
 * "#went.1" is a Token, and "verb" the KeySpan that the author named "verb"
 * (ids.ts). A Token's SpanId is generated, which the "#" shows, and happens
 * to be built from the Token's text. It must never be used as that text.
 *
 * One type for both kinds, because either may stand wherever a SpanId is wanted.
 * Made only in ids.ts. A string from storage is not one, and no cast makes it
 * one: ids.resolveIds() takes any strings, and gives a TokenSpan or null.
 */
export type SpanId = Branded<string, 'TextSelectionSpanId'>;

/**
 * A name declared in the OLX attribute categories=, such as "claim", that a
 * learner gives to a selected SelectableSpan.
 */
export type Category = string;

/** The Category of every member of a LearnerSelection where none are declared. Never stored. */
export const NO_CATEGORY: Category = '';

export interface Diagnostic {
  /** Any error blocks the activity: a wrong key must not reach a learner. */
  severity: 'error' | 'warning';
  code: string;
  message: string;
  source: AuthoredSourceRange;
}

// --- SyntaxTree: what textSelection.pegjs returns ---

type KeyRole = 'required' | 'optional' | 'decoy';

interface NodeBase {
  source: AuthoredSourceRange;
  /** Absent from the grammar's output. */
  display: DisplayTextRange;
}

/** Within a TextBlock, the display ranges of the leaves tile the TextBlock's range. */
export type LeafNode = NodeBase & (
  /** `value` is unescaped but not whitespace-normalized; the display slice is. */
  | { type: 'text'; value: string }
  /** One "\n" of the DisplayText. */
  | { type: 'break' }
  /** A cut, like an image, has an empty display range. */
  | { type: 'cut' }
  | { type: 'image'; alt: string; src: string }
);

export type ContainerNode = NodeBase & { children: InlineNode[] } & (
  | { type: 'emphasis' }
  | { type: 'strong' }
  /** `href` is unvalidated author input; the renderer must check its scheme. */
  | { type: 'link'; href: string }
  /** `id` and `category` are absent, not empty, when not authored. */
  | { type: 'key'; role: KeyRole; id?: string; category?: Category }
);

export type InlineNode = LeafNode | ContainerNode;

/** TODO(later): tables and code. Both need a rule for line breaks and indentation. */
type TextBlockKind =
  | { type: 'heading'; level: number }
  | { type: 'paragraph' }
  | { type: 'blockquote' }
  /** `indent` is the marker's source column; `ordinal` is null for bullets. */
  | { type: 'listItem'; indent: number; ordinal: number | null };

/**
 * One heading, paragraph, block quote or list item of the DisplayText. A
 * TextBlock is not an OLX block. TextBlocks are a flat list. List markers are
 * presentation, not DisplayText.
 */
export type TextBlock = NodeBase & { children: InlineNode[] } & TextBlockKind;

/** A node as parsed: without display ranges. */
export type Unplaced<T> = T extends { children: InlineNode[] }
  ? Omit<T, 'display' | 'children'> & { children: Unplaced<InlineNode>[] }
  : Omit<T, 'display'>;

export type Condition =
  | { type: 'all' }
  | {
    type: 'compare';
    variable: 'found' | 'errors';
    operator: '>' | '<' | '>=' | '<=' | '=';
    value: number;
  };

/** Chooses feedback, not the score: that is the grader's scoring= attribute. */
interface ScoringRule {
  /** Conjunction; empty is the fallback. */
  conditions: Condition[];
  feedback: string;
}

interface FeedbackById {
  /** Applies when any of these is in Stats.notedIds. */
  ids: string[];
  text: string;
}

/** What the grammar (textSelection.pegjs) returns for one AuthoredSource. */
export interface SyntaxTree {
  prompt: string;
  /** Null if there is none, which is also a diagnostic. */
  passage: { textBlocks: Unplaced<TextBlock>[]; source: AuthoredSourceRange } | null;
  rules: (ScoringRule & { source: AuthoredSourceRange })[];
  feedback: (FeedbackById & { source: AuthoredSourceRange })[];
}

// --- Walking the SyntaxTree ---
//
// These work on the tree as parsed and on the tree after passage.ts has given
// its nodes their ranges in the DisplayText.

/**
 * The source range of a node that no author wrote: one built from another
 * block's plain text (target=). Diagnostics never point at these.
 */
export const NOWHERE: AuthoredSourceRange = { start: 0, end: 0 };

/**
 * Every inline node under `nodes`, at any depth, in reading order. A
 * container such as emphasis comes before the nodes inside it.
 */
export function nodesIn<N extends { type: string; children?: any[] }>(
  nodes: readonly { children: N[] }[],
): N[] {
  return nodes.flatMap(node => node.children.flatMap(child =>
    [child, ...(child.children ? nodesIn<N>([child as { children: N[] }]) : [])]));
}

/** A bracketed part of the text to select in: [required], {optional} or ~~decoy~~. */
export type KeyNode = Extract<ContainerNode, { type: 'key' }>;
export const isKey = (node: InlineNode): node is KeyNode => node.type === 'key';

// --- Activity: the one model for the renderer, the graders and validation ---

/**
 * The OLX attribute pick=: one click selects a Token, a stretch, a TextBlock,
 * or a KeySpan (nothing else can be selected). A cut is a place in the
 * AuthoredSource where the author wrote § or a line break, and a stretch is
 * the Tokens between two neighbouring cuts.
 *
 * The values 'piece' and 'block' mean a Token and a TextBlock. Authors write
 * them in OLX and content stores them, so they keep the older words.
 */
export type PickRule = 'piece' | 'between-cuts' | 'block' | 'bracketed';

/** One word of the DisplayText. A Token is the smallest unit a learner can select. */
export interface Token extends DisplayTextRange {
  /** Index into Passage.textBlocks. */
  textBlock: number;
  /** Unique in the Passage (ids.ts). For the Token's text, slice Passage.displayText. */
  id: SpanId;
}

/** One or more neighbouring Tokens in one TextBlock, both ends inclusive. */
export interface TokenSpan {
  first: TokenIndex;
  last: TokenIndex;
}

/**
 * A TokenSpan that one click selects. PickRule decides which TokenSpans are
 * SelectableSpans. The DisplayTextRange is what is displayed as the
 * SelectableSpan: a stretch or TextBlock with the punctuation attached to
 * its ends.
 */
export interface SelectableSpan extends TokenSpan, DisplayTextRange {
  /** Neutral if no Token is in a KeySpan. Selecting a neutral SelectableSpan counts as wrong. */
  role: KeyRole | 'neutral';
}

/** A TokenSpan that the author bracketed as [required], {optional} or ~~decoy~~. */
export interface KeySpan extends TokenSpan {
  role: KeyRole;
  /** As the author wrote it, "verb". The SpanId made from it is the same string. */
  id?: string;
  category?: Category;
}

/**
 * The DisplayText with its TextBlocks, Tokens, SelectableSpans, answer key
 * and Categories: everything built from the second section of an
 * AuthoredSource and the OLX attributes pick= and categories=.
 *
 * A Passage is plain JSON: the server sends it to the browser. A Passage is
 * never mutated: its identity is a memo key.
 */
export interface Passage {
  displayText: DisplayText;
  textBlocks: TextBlock[];
  pick: PickRule;
  tokens: Token[];
  /** Disjoint, ascending. */
  selectableSpans: SelectableSpan[];
  /** The answer key, in the order of the DisplayText. KeySpans without Tokens are left out. */
  key: KeySpan[];
  /** Empty when none are declared. */
  categories: Category[];
}

/** The OLX attributes pick= and categories=, which a Passage is built with. */
export type PassageOptions = Pick<Passage, 'pick' | 'categories'>;

/**
 * A Passage with the prompt and the two feedback sections: everything built
 * from one AuthoredSource.
 */
export interface Activity {
  /** Markdown. */
  prompt: string;
  passage: Passage;
  rules: ScoringRule[];
  feedback: FeedbackById[];
}

// --- Tests on ranges of text and on TokenSpans ---

/** Do the ranges share any text? */
export const intersect = (a: DisplayTextRange, b: DisplayTextRange) => a.start < b.end && b.start < a.end;

/** Do the TokenSpans share a Token? */
export const meet = (a: TokenSpan, b: TokenSpan) => a.first <= b.last && b.first <= a.last;

/** Is every Token of the TokenSpan in one of `tokenSpans`? */
export function isCovered({ first, last }: TokenSpan, tokenSpans: TokenSpan[]): boolean {
  return integers(first, last).every(i =>
    tokenSpans.some(tokenSpan => tokenSpan.first <= i && i <= tokenSpan.last));
}

// --- Indices ---
//
// Where a TokenIndex or a SelectableSpanIndex comes from: the array it points
// into. Every cast from a plain number is in this section, but for the two
// places that read back an index this block wrote (selection.ts, useDragSelection.ts).
//
// There is no arithmetic on indices: code that needs some does it on plain
// numbers, and gets indices back from one of these functions.

const indicesOf = <Index extends number>(items: readonly unknown[]) =>
  items.map((_, i) => i as Index);

function find<Item, Index extends number>(items: Item[], test: (item: Item) => boolean) {
  const found = items.findIndex(test);
  return found < 0 ? null : found as Index;
}

/** Every index of `tokens`, ascending. */
export const tokenIndices = (tokens: Token[]) => indicesOf<TokenIndex>(tokens);

/** Every index of `selectableSpans`, ascending. */
export const selectableSpanIndices = (selectableSpans: SelectableSpan[]) =>
  indicesOf<SelectableSpanIndex>(selectableSpans);

/** The index of the first Token that passes, or null. */
export const findToken = (tokens: Token[], test: (token: Token) => boolean) =>
  find<Token, TokenIndex>(tokens, test);

/** The index of the first SelectableSpan that passes, or null. */
export const findSelectableSpan = (
  selectableSpans: SelectableSpan[], test: (selectable: SelectableSpan) => boolean,
) => find<SelectableSpan, SelectableSpanIndex>(selectableSpans, test);

/**
 * The SelectableSpans from one index through another, in either order. The
 * ends are plain numbers, and may be outside the array: what exists is
 * returned.
 */
export function selectableSpansBetween(
  selectableSpans: SelectableSpan[], from: number, to: number,
): SelectableSpanIndex[] {
  const lowest = Math.max(Math.min(from, to), 0);
  const highest = Math.min(Math.max(from, to), selectableSpans.length - 1);
  return integers(lowest, highest) as SelectableSpanIndex[];
}

// --- StoredSelection ---

/**
 * A TokenSpan as storage refers to it: from the first Token of what `first`
 * refers to, through the last Token of what `last` refers to. Both are always
 * written, even if they are the same. TokenSpan is the same thing in memory,
 * with indices in place of SpanIds. Made by ids.idsOf().
 */
export interface SpanEnds {
  first: SpanId;
  last: SpanId;
}

/**
 * One selected TokenSpan, as this block writes it. `category` is present
 * exactly when the input declares Categories.
 */
export interface StoredSpan extends SpanEnds {
  category?: Category;
}

/**
 * What one learner has selected in one TextSelectionInput, as the redux
 * field `selection` holds it. In memory the same thing is a LearnerSelection
 * (selection.ts). What comes back from storage is `unknown` until
 * selection.readStored() has read it.
 */
export interface StoredSelection {
  spans: StoredSpan[];
  /** A hash of the DisplayText that `spans` were selected in. */
  fingerprint: string;
}
