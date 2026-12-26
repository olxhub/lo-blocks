// packages/shared/components/blocks/language-arts/TextSelection/model.ts
//
// The data types of the four TextSelection blocks, and the small pure
// functions that construct or test values of those types. Nothing in this
// file depends on React or on the lo-blocks platform.
//
// Vocabulary. The comments in every file of this directory use these terms.
//
//   Authored source  The text an author writes inside a <TextSelectionInput>
//                    or <SimpleTextSelection> tag, or in the file that the
//                    OLX attribute src= names. It has up to four sections:
//                    a prompt; the text to select in, with Markdown-like
//                    markup and answer-key brackets; feedback rules chosen
//                    by the learner's counts; feedback for named key spans.
//   Syntax tree      What the grammar (textSelection.pegjs) returns for one
//                    authored source.
//   Display text     The second section with its markup removed: the
//                    characters the learner reads.
//   Text block       One heading, paragraph, block quote or list item of the
//                    display text. A text block is not an OLX block.
//   Token            One word of the display text. A token is the smallest
//                    unit a learner can select.
//   Token span       One or more neighbouring tokens inside one text block.
//   Cut              A place in the second section where the author wrote §
//                    or a line break. A stretch is the tokens between two
//                    neighbouring cuts.
//   Selectable span  A token span that one click selects. The OLX attribute
//                    pick= decides which token spans are selectable spans.
//   Key span         A token span that the author bracketed as [required],
//                    {optional} or ~~decoy~~. The answer key is all the key
//                    spans of one authored source. A selectable span that
//                    shares no token with a key span is neutral, and counts
//                    as wrong if the learner selects it.
//   Category         A name declared in the OLX attribute categories=, such
//                    as "claim", that a learner gives to a selected
//                    selectable span.
//   Answer           The selectable spans that one learner has selected in
//                    one TextSelectionInput, each with its category. In
//                    memory an answer is a Marks value (selection.ts).
//   ID               A string that identifies one token or one named key
//                    span in a stored answer (ids.ts). An ID is not a
//                    quotation of the display text.
//   Stored answer    An answer as the redux field `selection` holds it: a
//                    list of stored spans, which refer to tokens by ID, and
//                    a fingerprint of the display text (selection.ts).
//   Passage object   The display text with its text blocks, tokens,
//                    selectable spans, answer key and categories.
//   Activity object  A Passage object with the prompt and the two feedback
//                    sections: everything built from one authored source.
//
// A range is measured in characters (TextRange, SourceRange). A span is
// measured in tokens (TokenSpan, SelectableSpan, KeySpan).
//
// The sections of this file, in order: coordinates; the syntax tree and the
// functions that walk it; Passage and Activity; tests on ranges and token
// spans; the functions that create indices; the stored answer.

import type { Branded } from '@/lib/types/brand';
import { integers } from '@/lib/util';

// --- Coordinates ---
//
// Four kinds of number point into four different things: the display text,
// the authored source, Passage.tokens and Passage.selectableSpans. A value of one
// kind used as another is always a bug, and at run time nothing tells them
// apart; these types do. SpanId does the same for strings: an ID often looks
// like text of the passage, and must not be used as text.
//
// Counts, lengths and single offsets are plain numbers. An offset is used
// beside the text it points into, and added to and compared freely; branding
// it would cost a cast at every sum.

declare const RANGE_OF: unique symbol;

/**
 * A range of the display text: half-open, in UTF-16 units, so that
 * `text.slice(start, end)` is what it covers.
 *
 * `{ start, end }` may be written wherever one is wanted. Once a value has
 * this type it cannot be passed as a SourceRange: the phantom field differs.
 * It is optional and never set, so a range stays plain JSON. A brand would be
 * stricter, and need a cast at each of the many places a range is computed.
 */
export interface DisplayTextRange {
  start: number;
  end: number;
  readonly [RANGE_OF]?: 'display';
}

/**
 * A range of the source as authored, markup included: where a diagnostic
 * points. Same units as a TextRange and never interchangeable with one: the
 * two texts differ wherever there is markup. Only the grammar measures the
 * source; the rest of the block passes these on, to a message.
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
 * An index into Passage.selectableSpans: what a click, a mark and an edit name. A
 * range of them is given as `from` and `to` (selection.setRange): both inclusive,
 * in either order.
 *
 * The same number is usually also a valid TokenIndex, of some other token,
 * which is why the two are types. Given out by the functions under "Indices"
 * below, and read back in
 * the two places where this block wrote one: a mark, a data-selectable attribute.
 */
export type SelectableSpanIndex = Branded<number, 'SelectableSpanIndex'>;

/**
 * Identifies a token span of one passage: "#went.1" is a token, and "verb" the
 * key span that the author named "verb" (ids.ts). A token's ID is generated, which
 * the "#" shows, and happens to be built from the token's text. It must never be
 * used as that text.
 *
 * One type for both kinds, because either may stand wherever an ID is wanted.
 * Made only in ids.ts. A string from storage is not one, and no cast makes it
 * one: ids.resolveIds() takes any strings, and gives a TokenSpan or null.
 */
export type SpanId = Branded<string, 'TextSelectionSpanId'>;

/** The category of every mark where none are declared. Never stored. */
export const NO_CATEGORY = '';

export interface Diagnostic {
  /** Any error blocks the activity: a wrong key must not reach a learner. */
  severity: 'error' | 'warning';
  code: string;
  message: string;
  source: AuthoredSourceRange;
}

// --- Syntax tree: what textSelection.pegjs returns ---

type KeyRole = 'required' | 'optional' | 'decoy';

interface NodeBase {
  source: AuthoredSourceRange;
  /** Absent from the grammar's output. */
  display: DisplayTextRange;
}

/** Within a text block, the display ranges of the leaves tile the text block's range. */
export type LeafNode = NodeBase & (
  /** `value` is unescaped but not whitespace-normalized; the display slice is. */
  | { type: 'text'; value: string }
  /** One "\n" of the display text. */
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
  | { type: 'key'; role: KeyRole; id?: string; category?: string }
);

export type InlineNode = LeafNode | ContainerNode;

/** TODO(later): tables and code. Both need a rule for line breaks and indentation. */
type TextBlockKind =
  | { type: 'heading'; level: number }
  | { type: 'paragraph' }
  | { type: 'blockquote' }
  /** `indent` is the marker's source column; `ordinal` is null for bullets. */
  | { type: 'listItem'; indent: number; ordinal: number | null };

/** Text blocks are a flat list. List markers are presentation, not display text. */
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

export interface SyntaxTree {
  prompt: string;
  /** Null if there is none, which is also a diagnostic. */
  passage: { textBlocks: Unplaced<TextBlock>[]; source: AuthoredSourceRange } | null;
  rules: (ScoringRule & { source: AuthoredSourceRange })[];
  feedback: (FeedbackById & { source: AuthoredSourceRange })[];
}

// --- Walking the syntax tree ---
//
// These work on the tree as parsed and on the tree after passage.ts has given
// its nodes their ranges in the display text.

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

/** A marked stretch of the passage: [required], {optional} or ~~decoy~~. */
export type KeyNode = Extract<ContainerNode, { type: 'key' }>;
export const isKey = (node: InlineNode): node is KeyNode => node.type === 'key';

// --- Activity: the one model for the renderer, the graders and validation ---

/**
 * The pick= attribute: one click selects a token, a stretch, a text block, or
 * a key span (nothing else can be selected).
 *
 * The values 'piece' and 'block' mean a token and a text block. Authors write
 * them in OLX and content stores them, so they keep the older words.
 */
export type PickRule = 'piece' | 'between-cuts' | 'block' | 'bracketed';

export interface Token extends DisplayTextRange {
  /** Index into Passage.textBlocks. */
  textBlock: number;
  /** Unique in the passage (ids.ts). For the token's text, slice Passage.text. */
  id: SpanId;
}

/** Neighbouring tokens in one text block, both ends inclusive. */
export interface TokenSpan {
  first: TokenIndex;
  last: TokenIndex;
}

/**
 * The range is what is displayed as the selectable span: a stretch or text
 * block with the punctuation attached to its ends.
 */
export interface SelectableSpan extends TokenSpan, DisplayTextRange {
  role: KeyRole | 'neutral';
}

export interface KeySpan extends TokenSpan {
  role: KeyRole;
  /** As the author wrote it, "verb". The SpanId made from it is the same string. */
  id?: string;
  category?: string;
}

/**
 * Plain JSON: the server sends it to the browser. Never mutated: its identity
 * is a memo key.
 */
export interface Passage {
  /** Display text; text blocks joined by "\n\n", line breaks "\n". */
  displayText: string;
  textBlocks: TextBlock[];
  pick: PickRule;
  tokens: Token[];
  /** Disjoint, ascending. */
  selectableSpans: SelectableSpan[];
  /** In passage order. Key spans without tokens are left out. */
  key: KeySpan[];
  /** Empty when none are declared. */
  categories: string[];
}

/** The attributes that shape a passage. */
export type PassageOptions = Pick<Passage, 'pick' | 'categories'>;

export interface Activity {
  /** Markdown. */
  prompt: string;
  passage: Passage;
  rules: ScoringRule[];
  feedback: FeedbackById[];
}

// --- Tests on ranges of text and on token spans ---

/** Do the ranges share any text? */
export const intersect = (a: DisplayTextRange, b: DisplayTextRange) => a.start < b.end && b.start < a.end;

/** Do the token spans share a token? */
export const meet = (a: TokenSpan, b: TokenSpan) => a.first <= b.last && b.first <= a.last;

/** Is every token of the token span in one of `tokenSpans`? */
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

/** The index of the first token that passes, or null. */
export const findToken = (tokens: Token[], test: (token: Token) => boolean) =>
  find<Token, TokenIndex>(tokens, test);

/** The index of the first selectable span that passes, or null. */
export const findSelectableSpan = (
  selectableSpans: SelectableSpan[], test: (selectable: SelectableSpan) => boolean,
) => find<SelectableSpan, SelectableSpanIndex>(selectableSpans, test);

/**
 * The selectable spans from one index through another, in either order. The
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

// --- Stored answer ---

/**
 * A token span as storage refers to it: from the first token of what `first`
 * refers to, through the last token of what `last` refers to. Both are always
 * written, even if they are the same. TokenSpan is the same thing in memory,
 * with indices in place of IDs. Made by ids.idsOf().
 */
export interface SpanEnds {
  first: SpanId;
  last: SpanId;
}

/**
 * One selected token span, as this block writes it. `category` is present
 * exactly when the input declares categories.
 */
export interface StoredSpan extends SpanEnds {
  category?: string;
}

/**
 * The value of the field `selection`. What comes back from storage is
 * `unknown` until selection.readStored() has read it.
 */
export interface StoredSelection {
  spans: StoredSpan[];
  /** A hash of the text that `spans` were selected in. */
  fingerprint: string;
}
