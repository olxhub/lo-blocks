// packages/shared/components/blocks/language-arts/TextSelection/types.ts
//
// Data types shared by the TextSelection parser, model and selection helpers.

/** Half-open [start, end) in UTF-16 code units. */
export interface Span {
  start: number;
  end: number;
}

export interface Diagnostic {
  /** Any error means no model: a wrong answer key must not reach a learner. */
  severity: 'error' | 'warning';
  code: string;
  message: string;
  /** Position in the source string given to parseTextSelection. */
  source: Span;
}

export type Report = (severity: Diagnostic['severity'], code: string, message: string, source: Span) => void;

// --- Document tree ---

interface NodeBase {
  source: Span;
  /** Range in the display text; assigned by project(). */
  display: Span;
}

export type SegmentRole = 'required' | 'optional' | 'decoy';

/**
 * Within a block, the display ranges of the leaves tile the block's range, so a
 * renderer draws each text leaf as text.slice(display.start, display.end).
 */
export type LeafNode = NodeBase & (
  /** `value` is unescaped but not whitespace-normalized; the display slice is. */
  | { type: 'text'; value: string }
  | { type: 'break' }
  /** Authored § */
  | { type: 'mark' }
  /** No display text, so adding an image never shifts token indices. */
  | { type: 'image'; alt: string; src: string }
);

export type ContainerNode = NodeBase & { children: InlineNode[] } & (
  | { type: 'emphasis' }
  | { type: 'strong' }
  /** `href` is unvalidated author input; the renderer must check its scheme. */
  | { type: 'link'; href: string }
  | { type: 'annotation'; role: SegmentRole; label?: string }
);

export type InlineNode = LeafNode | ContainerNode;

/** Later: table, code (both need a rule for line breaks and indentation). */
export type BlockKind =
  | { type: 'heading'; level: number }
  | { type: 'paragraph' }
  | { type: 'blockquote' }
  /** `indent` is the marker's source column; `ordinal` is null for bullets. */
  | { type: 'listItem'; indent: number; ordinal: number | null };

/** Blocks are a flat list. List markers are presentation, not display text. */
export type Block = NodeBase & { children: InlineNode[] } & BlockKind;

// --- Scoring rules and targeted feedback (parsed here, evaluated by the grader) ---

export type Condition =
  | { type: 'all' }
  | {
    type: 'compare';
    variable: 'found' | 'errors' | 'incorrect';
    operator: '>' | '<' | '>=' | '<=' | '=';
    value: number;
  };

export interface ScoringRule {
  /** Conjunction; empty is the fallback. */
  conditions: Condition[];
  feedback: string;
  source: Span;
}

export interface TargetedFeedback {
  labels: string[];
  feedback: string;
  source: Span;
}

/** What textSelection.pegjs returns. Nodes have no `display` until project(). */
export interface ParsedSource {
  prompt: string;
  /** Null if there is none, which is also a diagnostic. */
  passage: { blocks: Block[]; source: Span } | null;
  scoring: ScoringRule[];
  targetedFeedback: TargetedFeedback[];
  diagnostics: Diagnostic[];
}

// --- Model ---

export type SelectionUnit = 'word' | 'sentence' | 'paragraph';

/** Display range of a token. Its index in `model.tokens` is what gets stored. */
export interface Token extends Span {
  unit: number;
}

export interface Unit {
  /** Includes the unit's own punctuation, but not surrounding whitespace. */
  display: Span;
  /** Half-open run of token indices; never empty. */
  tokens: Span;
  /** Always true for now; later false for captions or in-passage instructions. */
  selectable: boolean;
}

export interface Segment {
  role: SegmentRole;
  label?: string;
  tokens: number[];
  source: Span;
  display: Span;
}

export interface TextSelectionModel {
  prompt: string;
  blocks: Block[];
  /** Display text: what every display Span and HighlightSpan addresses. */
  text: string;
  /** Stored indices are meaningful only for this tokenizer and this content. */
  tokenizer: { name: string; version: number };
  unit: SelectionUnit;
  tokens: Token[];
  units: Unit[];
  /** The answer key, in passage order. */
  segments: Segment[];
  scoring: ScoringRule[];
  targetedFeedback: TargetedFeedback[];
}
