// packages/shared/components/blocks/language-arts/TextSelection/types.ts
//
// Data types shared by the grammar, the pure modules, the blocks and the renderer.
//
// Vocabulary. Piece: the smallest thing that can be selected, a word. Run:
// neighbouring pieces in one block. Choice: the run that one click takes. Key:
// the author's required, optional and decoy runs. Marks: the learner's answer
// as (choice, category) pairs. Selection: one stored record.

/** Half-open [start, end) in UTF-16 code units. */
export interface Span {
  start: number;
  end: number;
}

export interface Diagnostic {
  /** Any error blocks the activity: a wrong key must not reach a learner. */
  severity: 'error' | 'warning';
  code: string;
  message: string;
  /** Position in the source string. */
  source: Span;
}

// --- Syntax tree: what textSelection.pegjs returns ---

export type KeyRole = 'required' | 'optional' | 'decoy';

interface NodeBase {
  source: Span;
  /** Range in the display text. Absent from the grammar's output. */
  display: Span;
}

/**
 * Within a block, the display ranges of the leaves tile the block's range, so a
 * renderer draws each text leaf as text.slice(display.start, display.end).
 */
export type LeafNode = NodeBase & (
  /** `value` is unescaped but not whitespace-normalized; the display slice is. */
  | { type: 'text'; value: string }
  | { type: 'break' }
  /** Authored § */
  | { type: 'cut' }
  | { type: 'image'; alt: string; src: string }
);

export type ContainerNode = NodeBase & { children: InlineNode[] } & (
  | { type: 'emphasis' }
  | { type: 'strong' }
  /** `href` is unvalidated author input; the renderer must check its scheme. */
  | { type: 'link'; href: string }
  | { type: 'key'; role: KeyRole; id?: string; category?: string }
);

export type InlineNode = LeafNode | ContainerNode;

/** Later: tables and code (both need a rule for line breaks and indentation). */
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
  passage: { blocks: Unplaced<Block>[]; source: Span } | null;
  rules: (ScoringRule & { source: Span })[];
  feedback: (FeedbackById & { source: Span })[];
}

// --- Activity: the one model for renderer, graders and validators ---

/** Later: letters, syllables, punctuation. */
export type PieceKind = 'word';
export type Pick = 'piece' | 'between-cuts' | 'block' | 'bracketed';

export interface PassageOptions {
  piece: PieceKind;
  pick: Pick;
  categories: string[];
}

export interface Piece extends Span {
  /** Index into `blocks`. */
  block: number;
}

/** Piece indices, both inclusive, in one block. */
export interface Run {
  first: number;
  last: number;
}

export type ChoiceRole = KeyRole | 'neutral';

/** The Span is what is displayed as the choice: its pieces and their punctuation. */
export interface Choice extends Run, Span {
  role: ChoiceRole;
}

export interface KeyRun extends Run {
  role: KeyRole;
  id?: string;
  category?: string;
}

/** Plain JSON: it is built at content load and sent to the browser. */
export interface Passage {
  /** Display text; blocks joined by "\n\n", line breaks "\n". */
  text: string;
  blocks: Block[];
  /** Grouping depends on it: only `piece` merges neighbours. */
  pick: Pick;
  pieces: Piece[];
  /** Disjoint, ascending. */
  choices: Choice[];
  /** In passage order. Runs without pieces are left out. */
  key: KeyRun[];
  /** Empty when none are declared. */
  categories: string[];
}

export interface Activity {
  prompt: string;
  passage: Passage;
  rules: ScoringRule[];
  feedback: FeedbackById[];
}

// --- Stored answer ---

/** `category` is present exactly when the input declares categories. */
export interface Selection {
  /** An address: see address.ts. */
  span: string;
  category?: string;
}
