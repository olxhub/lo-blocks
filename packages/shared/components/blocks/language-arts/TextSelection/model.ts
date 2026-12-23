// packages/shared/components/blocks/language-arts/TextSelection/model.ts
//
// TextSelection source -> the one model used by the renderer, the grader,
// validators and dashboards:
//
//   source -> tree -> display text -> tokens -> units
//                                            -> segments (the answer key)
//
// The first step is textSelection.pegjs, which defines the source format. The
// rest is here because it depends on words and units, not on syntax.

import * as grammar from './_textSelectionParser';
import { wordTokenizer } from './tokenizer';
import type {
  Block, ContainerNode, Diagnostic, InlineNode, LeafNode, ParsedSource, Report, Segment, SelectionUnit, Span,
  TextSelectionModel, Token, Unit,
} from './types';

export interface ParseResult {
  /** Null if there is any error. */
  model: TextSelectionModel | null;
  diagnostics: Diagnostic[];
}

export function parseTextSelection(source: string, { unit = 'word' }: { unit?: SelectionUnit } = {}): ParseResult {
  const { prompt, passage, scoring, targetedFeedback, diagnostics } =
    grammar.parse(source, { recover: true }) as ParsedSource;
  const report: Report = (severity, code, message, at) => diagnostics.push({ severity, code, message, source: at });

  const blocks = passage?.blocks ?? [];
  const text = project(blocks);
  const ranges = wordTokenizer.tokenize(text, blocks);
  if (passage && !ranges.length) {
    report('error', 'empty-passage', 'The passage has nothing to select.', passage.source);
  }
  const { tokens, units } = buildUnits(blocks, text, ranges, unit, report);
  const segments = resolveSegments(blocks, tokens, units, report);
  checkFeedback({ scoring, targetedFeedback, segments }, report);

  if (diagnostics.some(d => d.severity === 'error')) return { model: null, diagnostics };
  return {
    model: {
      prompt,
      blocks,
      text,
      tokenizer: { name: wordTokenizer.name, version: wordTokenizer.version },
      unit,
      tokens,
      units,
      segments,
      scoring,
      targetedFeedback,
    },
    diagnostics,
  };
}

// --- Display text ---

function* leavesOf(nodes: InlineNode[]): Generator<LeafNode> {
  for (const node of nodes) {
    if ('children' in node) yield* leavesOf(node.children);
    else yield node;
  }
}

/**
 * Build the display text and fill in every node's display range.
 *
 * Blocks are separated by "\n\n" and line breaks are "\n". Runs of spaces and
 * tabs collapse, and are dropped at line edges, so that removing "§" from
 * "One. § Two." leaves a single space.
 */
function project(blocks: Block[]): string {
  let text = '';
  for (const block of blocks) {
    const leaves = [...leavesOf(block.children)];
    // An image-only block adds nothing, not even a separator.
    const visible = leaves.some(leaf => leaf.type === 'text' && leaf.value.trim());
    if (visible && text) text += '\n\n';

    const blockStart = text.length;
    let line: LeafNode[] = [];
    let lineStart = blockStart;
    const endLine = () => {
      if (text.length > lineStart && text.endsWith(' ')) text = text.slice(0, -1);
      for (const { display } of line) {
        display.start = Math.min(display.start, text.length);
        display.end = Math.min(display.end, text.length);
      }
      line = [];
    };
    for (const leaf of leaves) {
      if (leaf.type === 'break') endLine();
      const start = text.length;
      if (visible && leaf.type === 'break') {
        text += '\n';
        lineStart = text.length;
      } else if (visible && leaf.type === 'text') {
        const value = leaf.value.replace(/[ \t]+/g, ' ');
        text += start === lineStart || text.endsWith(' ') ? value.replace(/^ /, '') : value;
      }
      leaf.display = { start, end: text.length };
      if (leaf.type !== 'break') line.push(leaf);
    }
    endLine();
    placeContainer(block, blockStart);
  }
  return text;
}

/** A container spans its children; an empty one sits at `at`. Returns its end. */
function placeContainer(node: Block | ContainerNode, at: number): number {
  let end = at;
  for (const child of node.children) {
    end = 'children' in child ? placeContainer(child, end) : child.display.end;
  }
  node.display = { start: node.children[0]?.display.start ?? at, end };
  return end;
}

// --- Units ---

interface Boundary {
  offset: number;
  /** For diagnostics, when an author placed it. */
  source?: Span;
}

type BoundaryProvider = (blocks: Block[], tokens: Span[], text: string) => Boundary[];

const edges = ({ start, end }: Span): Boundary[] => [{ offset: start }, { offset: end }];

const blockEdges: BoundaryProvider = blocks => blocks.flatMap(block => edges(block.display));

const tokenEdges: BoundaryProvider = (_blocks, tokens) => tokens.flatMap(edges);

const lineBreaks: BoundaryProvider = blocks => blocks.flatMap(block =>
  [...leavesOf(block.children)].filter(leaf => leaf.type === 'break').flatMap(leaf => edges(leaf.display)));

const marks: BoundaryProvider = blocks => blocks.flatMap(block =>
  [...leavesOf(block.children)].filter(leaf => leaf.type === 'mark')
    .map(leaf => ({ offset: leaf.display.start, source: leaf.source })));

// A unit is the run of tokens between adjacent boundaries. Future providers:
//   regexp  matches in `text`: clauses at commas, a poem's lines
//   nlp     sentence segmentation, run at authoring time or version-pinned so
//           that stored answers keep their meaning
//
// A line break ends a sentence but not a paragraph: a transcript turn is one
// paragraph with its speaker on a line of its own.
const BOUNDARIES: Record<SelectionUnit, BoundaryProvider[]> = {
  word: [blockEdges, tokenEdges],
  sentence: [blockEdges, lineBreaks, marks],
  paragraph: [blockEdges],
};

function buildUnits(blocks: Block[], text: string, ranges: Span[], unit: SelectionUnit, report: Report) {
  const providers = BOUNDARIES[unit];
  const [ignored] = providers.includes(marks) ? [] : marks(blocks, ranges, text);
  if (ignored) {
    report('warning', 'ignored-mark', `"§" has no effect when unit="${unit}". Use unit="sentence", or escape it to show it.`, ignored.source!);
  }

  const boundaries = providers.flatMap(provider => provider(blocks, ranges, text));
  for (const { offset, source } of boundaries) {
    const split = ranges.find(token => token.start < offset && offset < token.end);
    if (split) {
      report('error', 'boundary-in-token', `This boundary falls inside "${text.slice(split.start, split.end)}", which can only be selected whole.`, source ?? blocks[0].source);
    }
  }

  const offsets = [...new Set(boundaries.map(b => b.offset))].sort((a, b) => a - b);
  const tokens: Token[] = [];
  const units: Unit[] = [];
  for (let i = 1; i < offsets.length; i++) {
    const first = tokens.length;
    while (tokens.length < ranges.length && ranges[tokens.length].start < offsets[i]) {
      tokens.push({ ...ranges[tokens.length], unit: units.length });
    }
    // No tokens, e.g. a line holding only "…": nothing to store, so not a unit.
    if (tokens.length === first) continue;
    const slice = text.slice(offsets[i - 1], offsets[i]);
    const start = offsets[i - 1] + slice.length - slice.trimStart().length;
    units.push({
      display: { start, end: start + slice.trim().length },
      tokens: { start: first, end: tokens.length },
      selectable: true,
    });
  }
  return { tokens, units };
}

// --- Segments ---

function resolveSegments(blocks: Block[], tokens: Token[], units: Unit[], report: Report): Segment[] {
  const segments: Segment[] = [];

  const visit = (nodes: InlineNode[], inside: boolean) => {
    for (const node of nodes) {
      if (!('children' in node)) continue;
      const isSegment = node.type === 'annotation';
      if (isSegment && inside) {
        report('error', 'nested-segment', 'Segments cannot be nested. Mark adjacent parts separately: {the} [dog].', node.source);
      } else if (isSegment) {
        const { role, label, source, display } = node;
        const covered = tokens.flatMap((t, i) => (t.start < display.end && display.start < t.end ? [i] : []));
        segments.push({ role, ...(label && { label }), tokens: covered, source, display });
      }
      visit(node.children, inside || isSegment);
    }
  };
  for (const block of blocks) visit(block.children, false);

  const roleOf = new Map(segments.flatMap(s => s.tokens.map(t => [t, s.role] as const)));
  for (const { role, tokens: covered, source, display } of segments) {
    if (!covered.length) {
      // An empty required segment could never be found. The others are inert.
      report(role === 'required' ? 'error' : 'warning', 'empty-segment', 'This segment has no words, so it cannot be selected. Punctuation needs no marking.', source);
      continue;
    }
    if (tokens[covered[0]].start < display.start || tokens[covered[covered.length - 1]].end > display.end) {
      report('error', 'segment-splits-token', 'This segment covers part of a word, which can only be selected whole.', source);
      continue;
    }
    const cut = [...new Set(covered.map(t => tokens[t].unit))].map(u => units[u])
      .filter(unit => unit.tokens.start < covered[0] || unit.tokens.end > covered[covered.length - 1] + 1);
    if (!cut.length) continue;
    // Selecting the required text would also select text that counts against
    // the learner, so no answer is fully correct.
    const unanswerable = role === 'required' && cut.some(unit =>
      tokens.slice(unit.tokens.start, unit.tokens.end).some((_, i) =>
        !['required', 'optional'].includes(roleOf.get(unit.tokens.start + i) ?? 'neutral')));
    if (unanswerable) {
      report('error', 'segment-splits-unit', 'This required segment is only part of what the learner selects at once, so no answer can be fully correct. Mark the whole unit, or add "§" around the segment.', source);
    } else {
      report('warning', 'segment-splits-unit', 'This segment is only part of what the learner selects at once.', source);
    }
  }
  return segments;
}

// --- Scoring rules and targeted feedback ---

function checkFeedback(
  { scoring, targetedFeedback, segments }: Pick<TextSelectionModel, 'scoring' | 'targetedFeedback' | 'segments'>,
  report: Report,
) {
  const fallback = scoring.findIndex(rule => !rule.conditions.length);
  for (const { source } of fallback < 0 ? [] : scoring.slice(fallback + 1)) {
    report('warning', 'unreachable-rule', 'This rule is never used: an earlier rule has no condition, so it always matches.', source);
  }
  const known = new Set(segments.map(s => s.label));
  for (const { labels, source } of targetedFeedback) {
    for (const name of labels.filter(label => !known.has(label))) {
      report('error', 'unknown-label', `No segment in the passage is labelled "${name}", so this feedback would never appear.`, source);
    }
  }
}
