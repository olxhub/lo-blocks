// packages/shared/components/blocks/language-arts/TextSelection/model.ts
//
// The data types of the four TextSelection blocks, and the small pure
// functions that construct or test values of those types. Nothing in this
// file depends on React or on the lo-blocks platform.
//
// Defined terms. In the comments of every file in this directory, a CamelCase
// word such as DisplayText or SelectableSpan is one of the types in this
// table. This file declares all of them except LearnerSelection
// (selection.ts).
//
//   AuthoredSource       the text an author writes inside the OLX tag
//   AuthoredSourceRange  some characters of the AuthoredSource
//   SyntaxTree           the AuthoredSource after parsing
//   DisplayText          the text the learner selects in, without markup
//   DisplayTextRange     some characters of the DisplayText
//   TextBlock            one paragraph, heading, block quote or list item
//   Token                one word of the DisplayText
//   TokenSpan            one or more neighbouring Tokens
//   SelectableSpan       a TokenSpan that one click selects
//   KeySpan              a TokenSpan that the author bracketed as an answer
//   Category             a name, such as "verb", for a selected SelectableSpan
//   Passage              the DisplayText with everything above it in this table
//   Activity             a Passage with its prompt and feedback
//   LearnerSelection     what one learner selected, in memory
//   StoredSelection      what one learner selected, as it is stored
//   StoredSpan           one selected TokenSpan in a StoredSelection
//   SpanId               the string by which a StoredSpan names a Token or a
//                        KeySpan
//
// A range is measured in characters, and a span in Tokens.
//
// The rest of this file declares the types in the order of the table, and
// follows one example through them. Its sections:
//
//   1. What the author writes        AuthoredSource, AuthoredSourceRange
//   2. What the grammar returns      SyntaxTree and its nodes
//   3. What the learner sees         DisplayText, DisplayTextRange, TextBlock
//   4. What a learner can select     Token, TokenSpan, SelectableSpan, KeySpan,
//                                    Category
//   5. Everything together           Passage, Activity
//   6. What the learner selected     StoredSelection, StoredSpan, SpanId
//   7. Functions on these types

import type { Branded } from '@/lib/types/brand';
import { integers } from '@/lib/util';

// --- 1. What the author writes ---
//
// A course author writes a block such as this one:
//
//   <TextSelectionInput pick="piece" categories="noun,verb">
//   Select the verb.
//   ---
//   Dogs [bark|sound:verb] *loudly*.
//   </TextSelectionInput>
//
// The three lines inside the tag are the AuthoredSource. The line "Select
// the verb." is the prompt. The line after "---" is the text to select in.
// The brackets in that line say that "bark" is a required answer, that the
// author names this answer "sound", and that its Category is "verb".

/**
 * The text an author writes inside a <TextSelectionInput> or
 * <SimpleTextSelection> tag, or in the file that the OLX attribute src=
 * names. An AuthoredSource has up to four sections, separated by --- lines:
 * a prompt; the text to select in, with Markdown-like markup and answer-key
 * brackets; feedback rules chosen by the learner's counts; feedback for
 * named KeySpans.
 */
export type AuthoredSource = string;

// A mistake in an AuthoredSource is reported to the author together with the
// place of the mistake. If the author of the example had also written
// "[loudly|sound]", using the name "sound" twice, the block would report
// this Diagnostic:
//
//   { severity: 'error', code: 'duplicate-span-id',
//     message: 'The ID "sound" is already used in this passage.',
//     source: { start: 44, end: 58 } }
//
// `source` is an AuthoredSourceRange. Characters 44 to 58 of that
// AuthoredSource are "[loudly|sound]".
//
// A Diagnostic is this block's own type, so that the grammar and
// validation.ts need not depend on the lo-blocks platform. authoring.ts
// converts each Diagnostic into the platform's error type, OLXLoadingError.

declare const RANGE_OF: unique symbol;

/**
 * A range of the AuthoredSource, markup included: where a Diagnostic points.
 * An AuthoredSourceRange has the same units as a DisplayTextRange and is
 * never interchangeable with one, because the two texts differ wherever
 * there is markup. Only the grammar measures the AuthoredSource. The rest of
 * the block passes an AuthoredSourceRange on, to a message.
 */
export interface AuthoredSourceRange {
  start: number;
  end: number;
  readonly [RANGE_OF]?: 'source';
}

export interface Diagnostic {
  /** Any error blocks the activity: a wrong key must not reach a learner. */
  severity: 'error' | 'warning';
  code: string;
  message: string;
  source: AuthoredSourceRange;
}

// --- 2. What the grammar returns ---
//
// The grammar in textSelection.pegjs parses an AuthoredSource into a
// SyntaxTree. The AuthoredSource of the example parses to:
//
//   { prompt: 'Select the verb.',
//     passage: { textBlocks: [{ type: 'paragraph', children: [
//       { type: 'text', value: 'Dogs ', source: { start: 21, end: 26 } },
//       { type: 'key', role: 'required', id: 'sound', category: 'verb',
//         source: { start: 26, end: 43 },
//         children: [{ type: 'text', value: 'bark', source: ... }] },
//       { type: 'text', value: ' ', source: ... },
//       { type: 'emphasis', source: ...,
//         children: [{ type: 'text', value: 'loudly', source: ... }] },
//       { type: 'text', value: '.', source: ... },
//     ] }] },
//     rules: [], feedback: [] }
//
// Each node has `source`, the node's AuthoredSourceRange. `rules` and
// `feedback` are the third and fourth sections of an AuthoredSource, which
// the example does not have.

/** What the grammar (textSelection.pegjs) returns for one AuthoredSource. */
export interface SyntaxTree {
  prompt: string;
  /** Null if there is none, which is also a diagnostic. */
  passage: { textBlocks: Unplaced<TextBlock>[]; source: AuthoredSourceRange } | null;
  rules: (ScoringRule & { source: AuthoredSourceRange })[];
  feedback: (FeedbackById & { source: AuthoredSourceRange })[];
}

// The nodes. The text to select in is a flat list of TextBlocks: the example
// has one, a paragraph. The children of a TextBlock are InlineNodes. An
// InlineNode is either a LeafNode, such as the text 'Dogs ', or a
// ContainerNode, such as the emphasis around 'loudly', which has children of
// its own.
//
// The same node types serve twice. The grammar returns nodes without the
// field `display`, which is the type Unplaced<TextBlock>. Section 3 says
// what adds `display`.

interface NodeBase {
  source: AuthoredSourceRange;
  /** Absent from the grammar's output. */
  display: DisplayTextRange;
}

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

type KeyRole = 'required' | 'optional' | 'decoy';

export type ContainerNode = NodeBase & { children: InlineNode[] } & (
  | { type: 'emphasis' }
  | { type: 'strong' }
  /** `href` is unvalidated author input; the renderer must check its scheme. */
  | { type: 'link'; href: string }
  /** `id` and `category` are absent, not empty, when not authored. */
  | { type: 'key'; role: KeyRole; id?: string; category?: Category }
);

export type InlineNode = LeafNode | ContainerNode;

/** A bracketed part of the text to select in: [required], {optional} or ~~decoy~~. */
export type KeyNode = Extract<ContainerNode, { type: 'key' }>;
export const isKey = (node: InlineNode): node is KeyNode => node.type === 'key';

/** A node as parsed: without display ranges. */
export type Unplaced<T> = T extends { children: InlineNode[] }
  ? Omit<T, 'display' | 'children'> & { children: Unplaced<InlineNode>[] }
  : Omit<T, 'display'>;

// The two feedback sections. An author who adds a third section writes lines
// such as "errors > 0: Look again at the adverb.", and each line becomes a
// ScoringRule. A fourth section gives feedback for named KeySpans, such as
// "sound: Barking is what the dogs do.", and each line becomes a
// FeedbackById.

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

// Two helpers for code that walks a SyntaxTree. Both work on nodes with and
// without `display`.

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

// --- 3. What the learner sees ---
//
// passage.ts takes the text nodes of the SyntaxTree and joins them into the
// DisplayText. For the example:
//
//   'Dogs bark loudly.'
//
// The brackets, the name "sound", the Category and the asterisks are gone.
// The prompt is not part of the DisplayText, and neither are the buttons or
// any other words that the block shows.

/**
 * The text that the learner selects in: the second section of an
 * AuthoredSource with its markup removed. The prompt and the other words that
 * the block shows are not part of the DisplayText. TextBlocks are separated
 * by "\n\n", and a line break inside a TextBlock is "\n".
 */
export type DisplayText = string;

// Every position after this point is a position in the DisplayText. "bark"
// is the DisplayTextRange { start: 5, end: 9 }, while in the AuthoredSource
// the same word is at 27 to 31. Mixing the two is always a bug, and at run
// time both are plain objects with two numbers, so the type checker is given
// a way to tell them apart: a phantom field.
//
// Counts, lengths and single offsets stay plain numbers. An offset is used
// beside the text it points into, and added to and compared freely; branding
// it would cost a cast at every sum.

/**
 * A range of the DisplayText: half-open, in UTF-16 units, so that
 * `displayText.slice(start, end)` is what it covers.
 *
 * `{ start, end }` may be written wherever a DisplayTextRange is wanted. Once
 * a value has this type it cannot be passed as an AuthoredSourceRange: the
 * phantom field differs. The phantom field is optional and never set, so a
 * range stays plain JSON. A brand would be stricter, and need a cast at each
 * of the many places a range is computed.
 */
export interface DisplayTextRange {
  start: number;
  end: number;
  readonly [RANGE_OF]?: 'display';
}

// passage.ts also writes each node's DisplayTextRange into the node, as
// `display`. A node that has `display` is a TextBlock or an InlineNode
// proper, no longer Unplaced. The paragraph of the example becomes:
//
//   { type: 'paragraph', source: ..., display: { start: 0, end: 17 },
//     children: [
//       { type: 'text', value: 'Dogs ', source: ...,
//         display: { start: 0, end: 5 } },
//       { type: 'key', role: 'required', id: 'sound', category: 'verb',
//         source: ..., display: { start: 5, end: 9 }, children: [...] },
//       ...and the other three nodes of section 2, each with `display`
//     ] }
//
// The renderer draws the DisplayText from these TextBlocks: `display` says
// which characters a node covers, and the node's type says how to draw them.

// --- 4. What a learner can select ---
//
// passage.ts splits the DisplayText into Tokens. A Token is one word, and it
// is the smallest thing a learner can select. The example has three Tokens:
// "Dogs", "bark" and "loudly". The Token "bark" is:
//
//   { start: 5, end: 9, textBlock: 0, id: '#bark' }

/** One word of the DisplayText. A Token is the smallest unit a learner can select. */
export interface Token extends DisplayTextRange {
  /** Index into Passage.textBlocks. */
  textBlock: number;
  /** Unique in the Passage (ids.ts). For the Token's text, slice Passage.displayText. */
  id: SpanId;
}

// Everything larger than a Token is a TokenSpan: a first Token and a last
// Token, given by their indices in Passage.tokens. "bark loudly" is the
// TokenSpan { first: 1, last: 2 }.

/**
 * An index into Passage.tokens. A TokenSpan holds two, both inclusive.
 *
 * A TokenIndex may index `tokens`, and be compared with another TokenIndex.
 * `first + 1` is a plain number again, rightly: it may be past the end. A
 * TokenIndex cannot be had from a number or from a SelectableSpanIndex by
 * assignment: the functions in section 7 give them out, from the array.
 */
export type TokenIndex = Branded<number, 'TokenIndex'>;

/** One or more neighbouring Tokens in one TextBlock, both ends inclusive. */
export interface TokenSpan {
  first: TokenIndex;
  last: TokenIndex;
}

// A SelectableSpan is a TokenSpan that one click selects. The OLX attribute
// pick= decides which TokenSpans those are. The example has pick="piece", so
// each Token is a SelectableSpan and there are three. The SelectableSpan
// "bark" is:
//
//   { first: 1, last: 1, start: 5, end: 9, role: 'required' }
//
// With pick="bracketed" the example would have only that one SelectableSpan,
// because only bracketed text can then be selected.
//
// A learner's click, and everything the block does after the click, names a
// SelectableSpan by its index in Passage.selectableSpans. "bark" has the
// SelectableSpanIndex 1. In the example 1 is also the TokenIndex of "bark".
// With pick="bracketed" the SelectableSpanIndex of "bark" would be 0 and its
// TokenIndex still 1, which is why the two kinds of index are separate
// types.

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

/**
 * An index into Passage.selectableSpans: what a click, a member of a
 * LearnerSelection and an edit name. A range of them is given as `from` and
 * `to` (selection.setRange): both inclusive, in either order.
 *
 * The same number is usually also a valid TokenIndex, of some other Token,
 * which is why the two are types. A SelectableSpanIndex is given out by the
 * functions in section 7, and read back in the two places where this block
 * wrote one: a LearnerSelection, a data-selectable attribute.
 */
export type SelectableSpanIndex = Branded<number, 'SelectableSpanIndex'>;

// A KeySpan is a TokenSpan that the author bracketed. The KeySpans of one
// AuthoredSource are its answer key. The example has one KeySpan, from
// "[bark|sound:verb]":
//
//   { first: 1, last: 1, role: 'required', id: 'sound', category: 'verb' }
//
// Square brackets make a KeySpan required, and braces make it optional.
// ~~Tildes~~ make it a decoy, which is wrong to select. Text with no brackets
// is wrong to select too; a decoy differs only in that the author can attach
// feedback to it.

/** A TokenSpan that the author bracketed as [required], {optional} or ~~decoy~~. */
export interface KeySpan extends TokenSpan {
  role: KeyRole;
  /** As the author wrote it, "verb". The SpanId made from it is the same string. */
  id?: string;
  category?: Category;
}

// A Category is a name that the learner gives to a selected SelectableSpan.
// The example declares two, 'noun' and 'verb', in the OLX attribute
// categories=. The learner chooses one before selecting, and a KeySpan with
// a Category is found only if the learner selected it in that Category.

/**
 * A name declared in the OLX attribute categories=, such as "claim", that a
 * learner gives to a selected SelectableSpan.
 */
export type Category = string;

/** The Category of every member of a LearnerSelection where none are declared. Never stored. */
export const NO_CATEGORY: Category = '';

// --- 5. Everything together ---
//
// A Passage holds the DisplayText and everything that sections 3 and 4 made
// from it. The Passage of the example:
//
//   { displayText: 'Dogs bark loudly.',
//     textBlocks: [the paragraph of section 3],
//     pick: 'piece',
//     tokens: [the Tokens "Dogs", "bark", "loudly"],
//     selectableSpans: [the three SelectableSpans],
//     key: [the KeySpan "bark"],
//     categories: ['noun', 'verb'] }
//
// The renderer and the graders read a Passage, and never the AuthoredSource.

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

// An Activity adds the other three sections of the AuthoredSource. For the
// example:
//
//   { prompt: 'Select the verb.', passage: the Passage above,
//     rules: [], feedback: [] }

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

// --- 6. What the learner selected ---
//
// Suppose a learner of the example chooses the Category "verb" and clicks
// "bark". In memory, what the learner selected is a LearnerSelection
// (selection.ts): the set of selected SelectableSpans, each with its
// Category.
//
//   Set { '1:verb' }
//
// The 1 is a SelectableSpanIndex, which means nothing once the author edits
// the text. So the redux field `selection` stores a StoredSelection, which
// names Tokens and KeySpans by SpanId:
//
//   { spans: [{ first: 'sound', last: 'sound', category: 'verb' }],
//     fingerprint: 'bcb294a3' }
//
// There are two kinds of SpanId. Every Token has a generated one, which
// begins with "#": the SpanId of the Token "bark" is '#bark'. A KeySpan that
// the author named has that name as its SpanId: 'sound'. The StoredSpan
// above uses 'sound' because the learner selected exactly that KeySpan. Had
// the learner selected "Dogs bark", the StoredSpan would be
// { first: '#Dogs', last: '#bark', category: 'verb' }.

/**
 * A string that identifies a TokenSpan of one Passage in a StoredSelection:
 * "#went.1" is a Token, and "verb" the KeySpan that the author named "verb"
 * (ids.ts). A Token's SpanId is generated, which the "#" shows, and happens
 * to be built from the Token's text. It must never be used as that text.
 *
 * One type for both kinds, because either may stand wherever a SpanId is wanted.
 * A SpanId is made only in ids.ts. A string from storage is not a SpanId, and
 * no cast makes it one: ids.resolveIds() takes any strings, and gives a
 * TokenSpan or null.
 */
export type SpanId = Branded<string, 'TextSelectionSpanId'>;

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

// --- 7. Functions on these types ---

/** Do the ranges share any text? */
export const intersect = (a: DisplayTextRange, b: DisplayTextRange) => a.start < b.end && b.start < a.end;

/** Do the TokenSpans share a Token? */
export const meet = (a: TokenSpan, b: TokenSpan) => a.first <= b.last && b.first <= a.last;

/** Is every Token of the TokenSpan in one of `tokenSpans`? */
export function isCovered({ first, last }: TokenSpan, tokenSpans: TokenSpan[]): boolean {
  return integers(first, last).every(i =>
    tokenSpans.some(tokenSpan => tokenSpan.first <= i && i <= tokenSpan.last));
}

// Where a TokenIndex or a SelectableSpanIndex comes from: the array it points
// into. Every cast from a plain number is in the functions below, but for the
// two places that read back an index this block wrote (selection.ts,
// useDragSelection.ts).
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
