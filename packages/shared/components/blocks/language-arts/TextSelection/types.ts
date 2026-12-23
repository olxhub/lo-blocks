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
//
// Numbers
//   start, end    half-open, in UTF-16 units: into the source in a field named
//                 `source`, otherwise into the display text.
//   first, last   indices into Passage.pieces, both inclusive.
//   choiceIndex, from, to   indices into Passage.choices; from..to is
//                 inclusive, in either order.

export interface TextRange {
  start: number;
  end: number;
}

/** The category of every mark where none are declared. Never stored. */
export const NO_CATEGORY = '';

export interface Diagnostic {
  /** Any error blocks the activity: a wrong key must not reach a learner. */
  severity: 'error' | 'warning';
  code: string;
  message: string;
  source: TextRange;
}

// --- Syntax tree: what textSelection.pegjs returns ---

export type KeyRole = 'required' | 'optional' | 'decoy';

interface NodeBase {
  source: TextRange;
  /** Range in the display text. Absent from the grammar's output. */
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
export type BlockKind =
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
  prompt: string;
  /** Null if there is none, which is also a diagnostic. */
  passage: { blocks: Unplaced<Block>[]; source: TextRange } | null;
  rules: (ScoringRule & { source: TextRange })[];
  feedback: (FeedbackById & { source: TextRange })[];
}

// --- Activity: the one model for the renderer, the graders and validation ---

/**
 * The piece= attribute. Only words today, so nothing reads it.
 * TODO(later): letters, syllables, punctuation: a rule in passage.findPieces()
 * and a spelling in address.ts for each.
 */
export type PieceKind = 'word';

/** The pick= attribute: one click selects a piece, a stretch, a block, or a run of the key (nothing else can be selected). */
export type PickRule = 'piece' | 'between-cuts' | 'block' | 'bracketed';

export interface PassageOptions {
  piece: PieceKind;
  pick: PickRule;
  categories: string[];
}

export interface Piece extends TextRange {
  /** Index into Passage.blocks. */
  block: number;
}

export interface Run {
  first: number;
  last: number;
}

export type ChoiceRole = KeyRole | 'neutral';

/** The range is what is displayed as the choice: a stretch or block with the punctuation attached to its ends. */
export interface Choice extends Run, TextRange {
  role: ChoiceRole;
}

export interface KeyRun extends Run {
  role: KeyRole;
  id?: string;
  category?: string;
}

/** Plain JSON: the server sends it to the browser. Never mutated: its identity is a memo key. */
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
  /** An address, not a TextRange. The name is the stored format's. */
  span: string;
  category?: string;
}
