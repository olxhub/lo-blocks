// packages/shared/components/blocks/language-arts/TextSelection/passage.ts
//
// Source -> tree -> activity. The activity is the one model used by the
// renderer, the graders and the validators:
//
//   blocks -> display text -> pieces -> choices, with roles from the key
//
// The source format is defined in textSelection.pegjs. What is here depends on
// words and choices, not on syntax.

import * as grammar from './_textSelectionParser';
import type {
  Activity, Block, Choice, ChoiceRole, ContainerNode, Diagnostic, InlineNode, KeyRun, LeafNode, Passage,
  PassageOptions, Pick, Piece, Run, Span, Tree, Unplaced,
} from './types';

/** Syntax only. Never throws: mistakes become diagnostics. */
export function parse(source: string): { tree: Tree; diagnostics: Diagnostic[] } {
  try {
    return grammar.parse(source, { recover: true });
  } catch (e) {
    // The parser is recursive. Anything else is a bug in the grammar.
    if (!(e instanceof RangeError)) throw e;
    return {
      tree: { prompt: '', passage: null, rules: [], feedback: [] },
      diagnostics: [error('too-deep', 'Brackets or emphasis are nested too deeply to read.', { start: 0, end: source.length })],
    };
  }
}

/** Null on any error. A string is another block's text: paragraphs, no key. */
export function buildActivity(source: Tree | string, options: PassageOptions):
  { activity: Activity | null; diagnostics: Diagnostic[] } {
  const tree = typeof source === 'string' ? treeOfText(source) : source;
  const { text, blocks } = layOut(tree.passage?.blocks ?? []);
  const pieces = findPieces(text, blocks);
  const keyNodes = nodesIn(blocks).filter(isKey);
  const key = keyNodes.flatMap(node => keyRun(node, pieces) ?? []);
  const choices = findChoices({ text, blocks, pieces, key }, options.pick)
    .map(choice => ({ ...choice, role: roleOf(choice, key) }));
  const passage: Passage = { text, blocks, pick: options.pick, pieces, choices, key, categories: options.categories };

  const diagnostics = [
    ...checkPieces(passage, keyNodes),
    ...checkKey(passage, keyNodes),
    ...checkChoices(passage, keyNodes),
    ...checkPick(passage, typeof source === 'string' ? null : tree.passage),
    ...checkFeedback(tree, keyNodes),
  ];
  if (diagnostics.some(d => d.severity === 'error')) return { activity: null, diagnostics };
  return {
    activity: {
      prompt: tree.prompt,
      passage,
      rules: tree.rules.map(({ conditions, feedback }) => ({ conditions, feedback })),
      feedback: tree.feedback.map(({ ids, text: message }) => ({ ids, text: message })),
    },
    diagnostics,
  };
}

// --- Tree ---

const NOWHERE: Span = { start: 0, end: 0 };

/** Blank lines separate paragraphs. Everything else is literal, "§" included. */
function treeOfText(text: string): Tree {
  // The same line ends as NewLine in the grammar.
  const blocks = text.replace(/\r\n?/g, '\n').split(/\n(?:[ \t]*\n)+/).map((paragraph): Unplaced<Block> => ({
    type: 'paragraph',
    source: NOWHERE,
    children: paragraph.split('\n').flatMap((value, i): Unplaced<InlineNode>[] => [
      ...(i > 0 ? [{ type: 'break' as const, source: NOWHERE }] : []),
      { type: 'text', value, source: NOWHERE },
    ]),
  }));
  return { prompt: '', passage: { blocks, source: NOWHERE }, rules: [], feedback: [] };
}

/** Every inline node, containers before their contents. */
function nodesIn<N extends { type: string; children?: any[] }>(nodes: readonly { children: N[] }[]): N[] {
  return nodes.flatMap(node => node.children.flatMap(child =>
    [child, ...(child.children ? nodesIn<N>([child as { children: N[] }]) : [])]));
}

type KeyNode = Extract<ContainerNode, { type: 'key' }>;
const isKey = (node: InlineNode): node is KeyNode => node.type === 'key';
const isLeaf = (node: InlineNode | Unplaced<InlineNode>) => !('children' in node);

// --- Display text ---

/**
 * The display text, and the blocks with their ranges in it.
 *
 * Runs of spaces and tabs collapse, and are dropped at line edges, so that
 * removing "§" from "One. § Two." leaves a single space.
 */
function layOut(blocks: Unplaced<Block>[]): { text: string; blocks: Block[] } {
  let text = '';
  const placed = blocks.map(block => {
    const leaves = nodesIn([block]).filter(isLeaf) as Unplaced<LeafNode>[];
    // A block of only images adds nothing, not even a separator.
    const visible = leaves.some(leaf => leaf.type === 'text' && leaf.value.trim());
    if (visible && text) text += '\n\n';
    const start = text.length;
    const ranges = new Map<unknown, Span>();
    const strings = visible ? displayStrings(leaves) : leaves.map(() => '');
    leaves.forEach((leaf, i) => {
      ranges.set(leaf, { start: text.length, end: text.length + strings[i].length });
      text += strings[i];
    });
    return place(block, start, ranges) as Block;
  });
  return { text, blocks: placed };
}

/** What each leaf of a block adds to the display text. */
function displayStrings(leaves: Unplaced<LeafNode>[]): string[] {
  const strings: string[] = [];
  let spaceAllowed = false; // not at the start of a line, nor after a space
  let lastText = -1; // on this line
  const endLine = () => {
    if (lastText >= 0) strings[lastText] = strings[lastText].replace(/ $/, '');
    spaceAllowed = false;
    lastText = -1;
  };
  leaves.forEach((leaf, i) => {
    if (leaf.type === 'break') endLine();
    strings[i] = leaf.type === 'break' ? '\n' : '';
    if (leaf.type !== 'text') return;
    const value = leaf.value.replace(/[ \t]+/g, ' ');
    strings[i] = spaceAllowed ? value : value.replace(/^ /, '');
    if (!strings[i]) return;
    spaceAllowed = !strings[i].endsWith(' ');
    lastText = i;
  });
  endLine();
  return strings;
}

/** A copy with display ranges. A container spans its children; an empty one sits at `at`. */
function place(node: Unplaced<Block> | Unplaced<InlineNode>, at: number, ranges: Map<unknown, Span>): Block | InlineNode {
  if (!('children' in node)) return { ...node, display: ranges.get(node)! } as InlineNode;
  let end = at;
  const children = node.children.map(child => {
    const placed = place(child, end, ranges) as InlineNode;
    end = placed.display.end;
    return placed;
  });
  return { ...node, children, display: { start: at, end } } as Block | InlineNode;
}

// --- Pieces ---
//
// The rule of thumb is that a piece is what a reader would point at as one
// thing. Punctuation, whitespace and emoji are not pieces.
//
// Stored addresses name words, so a change here can orphan answers. Explicit
// regexes, not Intl.Segmenter, whose output varies by runtime.
//
// Later: letters, syllables or punctuation as pieces. Chinese, Japanese and
// Thai also need another rule: here an unspaced run of text is one piece.

// One reference, not a dozen fragments. Must end in a letter, digit or slash,
// which leaves out the sentence's own punctuation.
const URL = String.raw`https?:\/\/[^\s<>"“”—]*[\p{L}\p{N}\/]`;
const DOI = String.raw`10\.\p{Nd}{4,9}\/[^\s<>"“”—]*[\p{L}\p{N}]`;

// U.S., e.g., a.m. -- with the final period, even when it also ends a sentence.
const INITIALISM = String.raw`(?:\p{L}\p{M}*\.){2,}(?![\p{L}\p{N}])`;

// Zero-width (non-)joiners occur inside words in Persian and Indic scripts;
// a soft hyphen is invisible.
const CHARACTERS = String.raw`[\p{L}\p{N}][\p{L}\p{M}\p{N}\u200C\u200D\u00AD]*`;

// Apostrophes (straight or curly) and hyphens join: don't, climate-related.
// They must be internal, since a final one may be a closing quote: workers'.
// Between digits, so do . , and en dash: 48,414  v1.2  5695–5709
// Other dashes and slashes separate: risks—including, majority–Black, and/or.
const JOINER = String.raw`(?:['’\-\u2010\u2011]|(?<=\p{N})[.,–](?=\p{N}))`;

// $20 and 67%: without the sign, selected text reused later misleads.
const WORD = String.raw`(?:\p{Sc}(?=\p{N}))?${CHARACTERS}(?:${JOINER}${CHARACTERS})*(?:(?<=\p{N})%)?`;

const WORDS = new RegExp([URL, DOI, INITIALISM, WORD].join('|'), 'gu');

/** Non-overlapping, non-empty, ascending; none contains whitespace. */
function findPieces(text: string, blocks: Block[]): Piece[] {
  let block = 0;
  return Array.from(text.matchAll(WORDS), ({ index, 0: word }) => {
    const end = index + word.length;
    while (blocks[block].display.end < end) block++;
    return { start: index, end, block };
  });
}

// --- Choices ---

const overlaps = (a: Span, b: Span) => a.start < b.end && b.start < a.end;

/** The run of pieces that a range touches, or null. */
function runWithin(span: Span, pieces: Piece[]): Run | null {
  const touched = pieces.flatMap((piece, i) => (overlaps(piece, span) ? [i] : []));
  return touched.length ? { first: touched[0], last: touched[touched.length - 1] } : null;
}

function keyRun({ role, id, category, display }: KeyNode, pieces: Piece[]): KeyRun | null {
  const run = runWithin(display, pieces);
  return run && { ...run, role, ...(id && { id }), ...(category && { category }) };
}

type Parts = Omit<Passage, 'choices' | 'pick' | 'categories'>;

/** The runs that one click takes, with what is displayed as each. */
function findChoices({ text, blocks, pieces, key }: Parts, pick: Pick): (Run & Span)[] {
  const bare = ({ first, last }: Run) => ({ first, last, start: pieces[first].start, end: pieces[last].end });
  switch (pick) {
    case 'piece': return pieces.map((_, i) => bare({ first: i, last: i }));
    case 'bracketed': return key.map(bare);
    case 'block': return stretches(blocks.map(block => block.display), pieces, text);
    case 'between-cuts': return stretches(blocks.flatMap(betweenCuts), pieces, text);
  }
}

/** Later: stretches found by a sentence splitter or an author's pattern. */
function betweenCuts(block: Block): Span[] {
  const cuts = nodesIn([block]).filter(node => node.type === 'cut' || node.type === 'break');
  const starts = [block.display.start, ...cuts.map(cut => cut.display.end)];
  const ends = [...cuts.map(cut => cut.display.start), block.display.end];
  return starts.map((start, i) => ({ start, end: ends[i] }));
}

/** A stretch without pieces, such as a line holding only "…", is not a choice. */
function stretches(spans: Span[], pieces: Piece[], text: string): (Run & Span)[] {
  return spans.flatMap(span => {
    const run = runWithin(span, pieces);
    return run ? [{ ...run, ...withPunctuation(run, span, pieces, text) }] : [];
  });
}

/** From the first piece to the last, and what is attached to them without a space. */
function withPunctuation({ first, last }: Run, within: Span, pieces: Piece[], text: string): Span {
  let { start } = pieces[first];
  let { end } = pieces[last];
  while (start > within.start && text[start - 1].trim()) start--;
  while (end < within.end && text[end].trim()) end++;
  return { start, end };
}

const meet = (a: Run, b: Run) => a.first <= b.last && b.first <= a.last;

function roleOf(choice: Run, key: KeyRun[]): ChoiceRole {
  const inside = key.filter(run => meet(run, choice));
  if (inside.some(run => run.role === 'required')) return 'required';
  if (inside.some(run => run.role === 'decoy')) return 'decoy';
  return isCovered(choice, inside) ? 'optional' : 'neutral';
}

/** Is every piece of `run` in one of `runs`? */
function isCovered({ first, last }: Run, runs: Run[]): boolean {
  for (let i = first; i <= last; i++) {
    if (!runs.some(run => meet(run, { first: i, last: i }))) return false;
  }
  return true;
}

// --- Validation ---

const problem = (severity: Diagnostic['severity']) =>
  (code: string, message: string, source: Span): Diagnostic => ({ severity, code, message, source });
const error = problem('error');
const warning = problem('warning');

function checkPieces({ text, blocks, pieces }: Passage, keyNodes: KeyNode[]): Diagnostic[] {
  const splits = (offset: number) => pieces.find(({ start, end }) => start < offset && offset < end);
  const check = (node: InlineNode, offsets: number[]) => {
    const [piece] = offsets.flatMap(offset => splits(offset) ?? []);
    return piece
      ? [error('split-piece', `This falls inside "${text.slice(piece.start, piece.end)}", which can only be selected whole.`, node.source)]
      : [];
  };
  return [
    ...nodesIn(blocks).filter(node => node.type === 'cut').flatMap(node => check(node, [node.display.start])),
    ...keyNodes.flatMap(node => check(node, [node.display.start, node.display.end])),
  ];
}

function checkKey({ pieces, categories }: Passage, keyNodes: KeyNode[]): Diagnostic[] {
  return keyNodes.flatMap((node, i) => {
    const { id, category, role, source } = node;
    const found: Diagnostic[] = [];
    if (id && keyNodes.findIndex(other => other.id === id) < i) {
      found.push(error('duplicate-id', `The ID "${id}" is already used in this passage.`, source));
    }
    if (category && !categories.includes(category)) {
      found.push(error('undeclared-category', `"${category}" is not one of the categories in categories="${categories.join(', ')}".`, source));
    }
    if (!keyRun(node, pieces)) {
      // A required run without words could never be found. The others are inert.
      const report = role === 'required' ? error : warning;
      found.push(report('empty-run', 'There are no words in these brackets, so this cannot be selected. Punctuation needs no brackets.', source));
    }
    return found;
  });
}

/** Each problem once per choice, however many runs are in it. */
function checkChoices({ pieces, choices, key }: Passage, keyNodes: KeyNode[]): Diagnostic[] {
  const nodes = keyNodes.filter(node => keyRun(node, pieces)); // one for each of `key`
  return choices.filter(choice => choice.role === 'required').flatMap(choice => {
    const inside = key.flatMap((run, i) => (meet(run, choice) ? [{ ...run, source: nodes[i].source }] : []));
    const required = inside.filter(run => run.role === 'required');
    const [first, ...others] = required.filter(run => run.category);
    const conflict = others.find(run => run.category !== first.category);
    return [
      ...(isCovered(choice, inside.filter(run => run.role !== 'decoy')) ? [] : [
        error('unanswerable', 'One click selects this required text together with text that counts against the learner, so no answer could be fully right. Bracket all of it, or cut around it with "§".', required[0].source),
      ]),
      ...(conflict ? [
        error('two-categories', 'One click selects this together with text required in another category, but a selection has only one category. Cut between them with "§".', conflict.source),
      ] : []),
    ];
  });
}

/** `authored` is null for another block's text, which may well be empty. */
function checkPick({ blocks, pick, pieces, key }: Passage, authored: Tree['passage']): Diagnostic[] {
  const [cut] = nodesIn(blocks).filter(node => node.type === 'cut');
  const nothing = pick === 'bracketed' && !key.length;
  return [
    ...(cut && pick !== 'between-cuts'
      ? [warning('ignored-cut', `"§" has no effect when pick="${pick}". Use pick="between-cuts", or write "\\§" to show it.`, cut.source)]
      : []),
    ...(nothing
      ? [error('no-brackets', 'pick="bracketed" needs something in brackets: [required], {optional} or ~~decoy~~.', authored?.source ?? NOWHERE)]
      : []),
    ...(authored && !pieces.length && !nothing
      ? [error('empty-passage', 'The passage has nothing to select.', authored.source)]
      : []),
  ];
}

function checkFeedback({ rules, feedback }: Tree, keyNodes: KeyNode[]): Diagnostic[] {
  const fallback = rules.findIndex(rule => !rule.conditions.length);
  const known = new Set(keyNodes.map(node => node.id));
  return [
    ...(fallback < 0 ? [] : rules.slice(fallback + 1)).map(({ source }) =>
      warning('unreachable-rule', 'This rule is never used: an earlier rule has no condition, so it always holds.', source)),
    ...feedback.flatMap(({ ids, source }) => ids.filter(id => !known.has(id)).map(id =>
      error('unknown-id', `Nothing in the passage has the ID "${id}", so this feedback would never appear.`, source))),
  ];
}
