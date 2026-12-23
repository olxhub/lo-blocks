// packages/shared/components/blocks/language-arts/TextSelection/types.ts
//
// Data types shared by the grammar, the pure modules, the blocks and the renderer.
//
// Vocabulary
//   Source        what the author typed. Display text: what the learner reads,
//                 without markup (`Passage.text`).
//   Block         a heading, paragraph, quote or list item of the passage. Not
//                 an OLX block.
//   Piece         the smallest thing that can be selected: a word.
//   Run           neighbouring pieces in one block.
//   Cut           an authored § or a line break. Stretch: the text between two.
//   Choice        the run that one click takes. pick= decides which runs are
//                 choices.
//   Key           the author's answer: runs that are required, optional or
//                 decoys. A choice that meets none of them is neutral, which
//                 is wrong if selected.
//   Marks         the learner's answer in memory: (choice, category) pairs.
//   Selection     the learner's answer as stored: one record per selected run.
//   Address       how a selection names its run: by its words, not by offsets
//                 (address.ts).
//   Tree          the syntax of a source. Activity: the checked model built
//                 from it, which everything after loading uses.
//
// Numbers
//   start, end    half-open [start, end) in UTF-16 code units. Into the source
//                 in a field named `source`; otherwise into the display text.
//   first, last   indices into Passage.pieces, both inclusive.
//   choiceIndex   index into Passage.choices. So are `from` and `to`: both
//                 inclusive, in either order.
//   offset, length  the platform's highlight shape (lib/highlight), only in
//                 what marks.selectedRanges() returns.

export interface TextRange {
  start: number;
  end: number;
}

/** The category of every mark in a passage that declares none. Never stored. */
export const NO_CATEGORY = '';

export interface Diagnostic {
  /** Any error blocks the activity: a wrong key must not reach a learner. */
  severity: 'error' | 'warning';
  code: string;
  message: string;
  /** Position in the source string. */
  source: TextRange;
}

// --- Syntax tree: what textSelection.pegjs returns ---

export type KeyRole = 'required' | 'optional' | 'decoy';

interface NodeBase {
  source: TextRange;
  /** Range in the display text. Absent from the grammar's output. */
  display: TextRange;
}

/**
 * Within a block, the display ranges of the leaves tile the block's range, so a
 * renderer draws each text leaf as text.slice(display.start, display.end).
 */
export type LeafNode = NodeBase & (
  /** `value` is unescaped but not whitespace-normalized; the display slice is. */
  | { type: 'text'; value: string }
  /** A line break: one "\n" of the display text. */
  | { type: 'break' }
  /** An authored §. Like an image, it adds nothing to the display text: its range is empty. */
  | { type: 'cut' }
  | { type: 'image'; alt: string; src: string }
);

export type ContainerNode = NodeBase & { children: InlineNode[] } & (
  | { type: 'emphasis' }
  | { type: 'strong' }
  /** `href` is unvalidated author input; the renderer must check its scheme. */
  | { type: 'link'; href: string }
  /** One bracket of the key. `id` and `category` are absent, not empty, when not authored. */
  | { type: 'key'; role: KeyRole; id?: string; category?: string }
);

export type InlineNode = LeafNode | ContainerNode;

/** TODO(later): tables and code. Both need a rule for line breaks and indentation. */
export type BlockKind =
  | { type: 'heading'; level: number }
  | { type: 'paragraph' }
  | { type: 'blockquote' }
  /** `indent` is the marker's source column; `ordinal` is null for bullets. */
  | { type: 'listItem'; indent: number; ordinal: number | null };

/** Blocks are a flat list. List markers are presentation, not display text. */
export type Block = NodeBase & { children: InlineNode[] } & BlockKind;

/** A node without its display range. */
export type Unplaced<T> = T extends { children: InlineNode[] }
  ? Omit<T, 'display' | 'children'> & { children: Unplaced<InlineNode>[] }
  : Omit<T, 'display'>;

export type Condition =
  | { type: 'all' }
  | { type: 'compare'; variable: 'found' | 'errors'; operator: '>' | '<' | '>=' | '<=' | '='; value: number };

/** Chooses feedback, not the score: that is the grader's scoring= attribute. */
export interface ScoringRule {
  /** Conjunction; empty is the fallback. */
  conditions: Condition[];
  feedback: string;
}

export interface FeedbackById {
  /** Applies when any of these is touched. */
  ids: string[];
  text: string;
}

export interface Tree {
  /** Markdown. */
  prompt: string;
  /** Null if there is none, which is also a diagnostic. */
  passage: { blocks: Unplaced<Block>[]; source: TextRange } | null;
  rules: (ScoringRule & { source: TextRange })[];
  feedback: (FeedbackById & { source: TextRange })[];
}

// --- Activity: the one model for the renderer, the graders and validation ---

/**
 * The piece= attribute. Only words today, so nothing reads it. Another kind
 * would be another rule in passage.findPieces() and another spelling in
 * address.ts.
 * TODO(later): letters, syllables, punctuation.
 */
export type PieceKind = 'word';

/**
 * The pick= attribute: what one click selects.
 *   piece         one piece
 *   between-cuts  a stretch
 *   block         a block
 *   bracketed     a run of the key; other text cannot be selected
 */
export type PickRule = 'piece' | 'between-cuts' | 'block' | 'bracketed';

export interface PassageOptions {
  piece: PieceKind;
  pick: PickRule;
  categories: string[];
}

export interface Piece extends TextRange {
  /** Index into `blocks`. */
  block: number;
}

/** Piece indices, both inclusive, in one block. */
export interface Run {
  first: number;
  last: number;
}

/** neutral: meets no run of the key. */
export type ChoiceRole = KeyRole | 'neutral';

/**
 * The range is what is displayed as the choice. For a stretch or a block that
 * includes the punctuation attached to its first and last pieces.
 */
export interface Choice extends Run, TextRange {
  role: ChoiceRole;
}

/** One bracket of the key, as the pieces in it. */
export interface KeyRun extends Run {
  role: KeyRole;
  id?: string;
  category?: string;
}

/**
 * Plain JSON, as it is part of the content that a server sends to the browser.
 * Never mutated: address.ts and TextSelectionInput.ts memoize on its identity.
 */
export interface Passage {
  /** Display text; blocks joined by "\n\n", line breaks "\n". */
  text: string;
  blocks: Block[];
  /** Kept for marks.groupMarks(): only `piece` merges neighbouring choices into one selection. */
  pick: PickRule;
  pieces: Piece[];
  /** Disjoint, ascending. */
  choices: Choice[];
  /** In passage order. Runs without pieces are left out. */
  key: KeyRun[];
  /** Empty when none are declared. */
  categories: string[];
}

export interface Activity {
  /** Markdown. */
  prompt: string;
  passage: Passage;
  rules: ScoringRule[];
  feedback: FeedbackById[];
}

// --- Stored answer ---

/** `category` is present exactly when the input declares categories. */
export interface Selection {
  /** An address (address.ts), not a TextRange. The name is the stored format's. */
  span: string;
  category?: string;
}
