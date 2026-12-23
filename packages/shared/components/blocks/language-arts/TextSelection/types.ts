// packages/shared/components/blocks/language-arts/TextSelection/types.ts
//
// Data types shared by the grammar, the pure modules, the blocks and the renderer.
//
// Vocabulary
//   Display text  what the learner reads: the source without markup (Passage.text).
//   Block         a heading, paragraph, quote or list item. Not an OLX block.
//   Piece         the smallest thing that can be selected: a word.
//   Run           neighbouring pieces in one block.
//   Cut           an authored § or a line break. Stretch: the text between two.
//   Choice        the run that one click takes; pick= decides which runs are choices.
//   Key           the author's answer: required, optional and decoy runs. A
//                 choice that meets none is neutral, and wrong if selected.
//   Marks         the learner's answer in memory: (choice, category) pairs.
//   Selection     the learner's answer as stored: one record per selected run,
//                 which it names by an address (address.ts).
//   Tree          the syntax of a source. Activity: the checked model built from it.

import type { Branded } from '@/lib/types/brand';

// --- Coordinates ---
//
// Four kinds of number point into four different things: the display text,
// the authored source, Passage.pieces and Passage.choices. A value of one kind
// used as another is always a bug, and at run time nothing tells them apart;
// these types do. So does Address, for the string that names a run in storage.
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
export interface TextRange {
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
export interface SourceRange {
  start: number;
  end: number;
  readonly [RANGE_OF]?: 'source';
}

/**
 * An index into Passage.pieces. A Run holds two, both inclusive.
 *
 * May index `pieces`, and be compared with another. `first + 1` is a plain
 * number again, rightly: it may be past the end. Not to be had from a number
 * or a ChoiceIndex by assignment: indices.ts gives them out, from the array.
 */
export type PieceIndex = Branded<number, 'PieceIndex'>;

/**
 * An index into Passage.choices: what a click, a mark and an edit name. In
 * `from` and `to` the two are inclusive, in either order.
 *
 * The same number is usually also a valid PieceIndex, of some other word,
 * which is why the two are types. Given out by indices.ts, and read back in
 * the two places where this block wrote one: a mark, a data-choice attribute.
 */
export type ChoiceIndex = Branded<number, 'ChoiceIndex'>;

/**
 * The stored name of a run: "went.1", "went home", "#verb" (address.ts).
 *
 * Made only by address.addressOf(), so a value of this type is canonical for
 * the passage it was made from. A string from storage is not one, and no cast
 * makes it one: address.resolveAddress() takes any string and gives a Run, or
 * null. Nothing else may be done with an address but store and compare it.
 */
export type Address = Branded<string, 'TextSelectionAddress'>;

/** The category of every mark where none are declared. Never stored. */
export const NO_CATEGORY = '';

export interface Diagnostic {
  /** Any error blocks the activity: a wrong key must not reach a learner. */
  severity: 'error' | 'warning';
  code: string;
  message: string;
  source: SourceRange;
}

// --- Syntax tree: what textSelection.pegjs returns ---

type KeyRole = 'required' | 'optional' | 'decoy';

interface NodeBase {
  source: SourceRange;
  /** Absent from the grammar's output. */
  display: TextRange;
}

/** Within a block, the display ranges of the leaves tile the block's range. */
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
type BlockKind =
  | { type: 'heading'; level: number }
  | { type: 'paragraph' }
  | { type: 'blockquote' }
  /** `indent` is the marker's source column; `ordinal` is null for bullets. */
  | { type: 'listItem'; indent: number; ordinal: number | null };

/** Blocks are a flat list. List markers are presentation, not display text. */
export type Block = NodeBase & { children: InlineNode[] } & BlockKind;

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

export interface Tree {
  prompt: string;
  /** Null if there is none, which is also a diagnostic. */
  passage: { blocks: Unplaced<Block>[]; source: SourceRange } | null;
  rules: (ScoringRule & { source: SourceRange })[];
  feedback: (FeedbackById & { source: SourceRange })[];
}

// --- Activity: the one model for the renderer, the graders and validation ---

/**
 * The pick= attribute: one click selects a piece, a stretch, a block, or a run
 * of the key (nothing else can be selected).
 */
export type PickRule = 'piece' | 'between-cuts' | 'block' | 'bracketed';

export interface Piece extends TextRange {
  /** Index into Passage.blocks. */
  block: number;
  /** What an address calls it (address.ts): unique in the passage. */
  name: string;
}

/** Neighbouring pieces in one block, both ends inclusive. */
export interface Run {
  first: PieceIndex;
  last: PieceIndex;
}

/**
 * The range is what is displayed as the choice: a stretch or block with the
 * punctuation attached to its ends.
 */
export interface Choice extends Run, TextRange {
  role: KeyRole | 'neutral';
}

export interface KeyRun extends Run {
  role: KeyRole;
  id?: string;
  category?: string;
}

/**
 * Plain JSON: the server sends it to the browser. Never mutated: its identity
 * is a memo key.
 */
export interface Passage {
  /** Display text; blocks joined by "\n\n", line breaks "\n". */
  text: string;
  blocks: Block[];
  pick: PickRule;
  pieces: Piece[];
  /** Disjoint, ascending. */
  choices: Choice[];
  /** In passage order. Runs without pieces are left out. */
  key: KeyRun[];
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

// --- Stored answer ---

/**
 * A record of the answer as this block writes it. `category` is present
 * exactly when the input declares categories.
 *
 * What comes back from storage is `unknown` until marks.decode() has read it:
 * there `span` is any string (selectionsSchema in TextSelectionInput.ts).
 */
export interface Selection {
  /** The name is the stored format's. */
  span: Address;
  category?: string;
}
