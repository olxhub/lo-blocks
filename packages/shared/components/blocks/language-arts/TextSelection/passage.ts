// packages/shared/components/blocks/language-arts/TextSelection/passage.ts
//
// Builds the activity: the one model that the renderer, the graders and
// validation all read. Nothing else in the block looks at the authored source.
//
//   source  --parse()-->  tree  --buildActivity()-->  activity
//
// parse() is the grammar (textSelection.pegjs). buildActivity() works in
// three steps, each of which needs the one before:
//
//   1. Display text  The source without its markup: what the learner reads.
//   2. Pieces        The words of the display text.
//   3. Choices       What one click selects, which depends on pick=. Each
//                    gets a role from the key, the author's brackets.
//
// Example. The authored passage
//
//   [Feedback helps.] § Praise *alone* does not.
//
//   display text   "Feedback helps. Praise alone does not."
//   pieces         Feedback, helps, Praise, alone, does, not
//   key            one required run: pieces 0-1
//   choices, by pick=
//     piece          six, one per piece; the first two are required
//     between-cuts   "Feedback helps." (required), "Praise alone does not."
//     bracketed      "Feedback helps", and nothing else can be selected
//     block          the whole paragraph. That mixes required text with
//                    other text, so validation refuses it.
//
// This file builds the model whether or not it makes sense. validation.ts
// then says what is wrong with it.

import { namesOf } from './address';
import * as grammar from './_textSelectionParser';
import { pieceIndices } from './indices';
import { intersect, isCovered, meet } from './ranges';
import { isKey, nodesIn, NOWHERE, type KeyNode } from './tree';
import type {
  Activity, Block, Choice, Diagnostic, InlineNode, KeyRun, LeafNode, Passage,
  PassageOptions, PickRule, Piece, Run, TextRange, Tree, Unplaced,
} from './types';
import { error, validate } from './validation';

/**
 * Source to tree: syntax only. Never throws; an author's mistakes come back
 * as diagnostics, with as much of the tree as could be read.
 */
export function parse(source: string): { tree: Tree; diagnostics: Diagnostic[] } {
  try {
    return grammar.parse(source, { recover: true });
  } catch (e) {
    // Deep nesting overflows the parser's stack. Anything else is a bug in the grammar.
    if (!(e instanceof RangeError)) throw e;
    const everything = { start: 0, end: source.length };
    return {
      tree: { prompt: '', passage: null, rules: [], feedback: [] },
      diagnostics: [
        error('too-deep', 'Brackets or emphasis are nested too deeply to read.', everything),
      ],
    };
  }
}

/**
 * Tree to activity. `source` is a parsed tree, or, for target=, the plain
 * text of another OLX block: that becomes paragraphs with no key.
 *
 * `activity` is null if any diagnostic is an error. The diagnostics returned
 * are validation's only; the caller already has the parser's.
 */
export function buildActivity(source: Tree | string, options: PassageOptions):
  { activity: Activity | null; diagnostics: Diagnostic[] } {
  const tree = typeof source === 'string' ? treeOfText(source) : source;
  const { text, blocks } = layOut(tree.passage?.blocks ?? []);
  const pieces = findPieces(text, blocks);
  const keyNodes = nodesIn(blocks).filter(isKey);
  const key = keyNodes.flatMap(node => keyRunOf(node, pieces) ?? []);
  const choices = findChoices({ text, blocks, pieces, key }, options.pick)
    .map(choice => ({ ...choice, role: roleOf(choice, key) }));
  const passage: Passage = {
    text, blocks, pick: options.pick, pieces, choices, key, categories: options.categories,
  };

  const diagnostics = validate(passage, keyNodes, typeof source === 'string' ? null : tree);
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

// --- Plain text as a tree (target=) ---

/** Blank lines separate paragraphs. Everything else is literal, "§" included. */
function treeOfText(text: string): Tree {
  // The same line endings as the grammar's NewLine rule accepts.
  const paragraphs = text.replace(/\r\n?/g, '\n').split(/\n(?:[ \t]*\n)+/);
  const blocks = paragraphs.map((paragraph): Unplaced<Block> => ({
    type: 'paragraph',
    source: NOWHERE,
    children: paragraph.split('\n').flatMap((value, i): Unplaced<InlineNode>[] => [
      ...(i > 0 ? [{ type: 'break' as const, source: NOWHERE }] : []),
      { type: 'text', value, source: NOWHERE },
    ]),
  }));
  return { prompt: '', passage: { blocks, source: NOWHERE }, rules: [], feedback: [] };
}

const isLeaf = (node: InlineNode | Unplaced<InlineNode>) => !('children' in node);

// --- Display text ---

/**
 * Step 1. Builds the display text, and gives every node of the tree its range
 * in it.
 *
 * Spaces are tidied on the way: a run of spaces becomes one, and spaces at
 * the start or end of a line are dropped. So "One. § Two." has a single space
 * between the sentences, though the source has one on each side of the cut.
 */
function layOut(blocks: Unplaced<Block>[]): { text: string; blocks: Block[] } {
  let text = '';
  const placed = blocks.map(block => {
    const leaves = nodesIn([block]).filter(isLeaf) as Unplaced<LeafNode>[];
    // A block of only images adds nothing, not even a separator.
    const visible = leaves.some(leaf => leaf.type === 'text' && leaf.value.trim());
    if (visible && text) text += '\n\n';
    const start = text.length;
    const ranges = new Map<unknown, TextRange>();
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
  // False at the start of a line and after a space: a space here would double up.
  let spaceAllowed = false;
  // Index of the last leaf that put text on the current line, or -1.
  let lastText = -1;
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

/**
 * A copy of the node with display ranges filled in. A leaf's range comes from
 * `ranges`; a container spans its children; an empty container is an empty
 * range at `at`.
 */
function place(
  node: Unplaced<Block> | Unplaced<InlineNode>, at: number, ranges: Map<unknown, TextRange>,
): Block | InlineNode {
  if (!('children' in node)) return { ...node, display: ranges.get(node)! } as InlineNode;
  let end = at;
  const children = node.children.map(child => {
    const placed = place(child, end, ranges) as InlineNode;
    end = placed.display.end;
    return placed;
  });
  return { ...node, children, display: { start: at, end } } as Block | InlineNode;
}

// --- Step 2. Pieces ---
//
// A piece is what a reader would point at as one thing: a word, a number, a
// URL. Punctuation, whitespace and emoji are not pieces.
//
// Stored answers name pieces by their text (address.ts), so if these rules
// split a passage differently, existing answers stop resolving. That is why
// the rules are explicit regexes and not Intl.Segmenter, whose output varies
// between browsers and Node versions.
//
// TODO(later): Chinese, Japanese and Thai need another rule: here an unspaced
// run of text is one piece.

// A URL or DOI is one piece. It ends in a letter, digit or slash, which leaves
// out the sentence's own punctuation.
const URL_PATTERN = String.raw`https?:\/\/[^\s<>"“”—]*[\p{L}\p{N}\/]`;
const DOI_PATTERN = String.raw`10\.\p{Nd}{4,9}\/[^\s<>"“”—]*[\p{L}\p{N}]`;

// U.S., e.g., a.m. -- with the final period, even when it also ends a sentence.
const INITIALISM_PATTERN = String.raw`(?:\p{L}\p{M}*\.){2,}(?![\p{L}\p{N}])`;

// Zero-width (non-)joiners occur inside Persian and Indic words; a soft hyphen
// is invisible.
const LETTERS_PATTERN = String.raw`[\p{L}\p{N}][\p{L}\p{M}\p{N}\u200C\u200D\u00AD]*`;

// Apostrophes (straight or curly) and hyphens join: don't, climate-related.
// They must be internal, since a final one may be a closing quote: workers'.
// Between digits, so do . , and en dash: 48,414  v1.2  5695–5709
// Other dashes and slashes separate: risks—including, majority–Black, and/or.
const JOINER_PATTERN = String.raw`(?:['’\-\u2010\u2011]|(?<=\p{N})[.,–](?=\p{N}))`;

// $20 and 67%: without the sign, selected text reused later misleads.
const WORD_PATTERN = [
  String.raw`(?:\p{Sc}(?=\p{N}))?`,
  `${LETTERS_PATTERN}(?:${JOINER_PATTERN}${LETTERS_PATTERN})*`,
  String.raw`(?:(?<=\p{N})%)?`,
].join('');

const PIECE = new RegExp(
  [URL_PATTERN, DOI_PATTERN, INITIALISM_PATTERN, WORD_PATTERN].join('|'),
  'gu',
);

/**
 * The pieces of the display text, in order. They do not overlap and none is
 * empty. None contains whitespace, so none crosses a block, and address.ts
 * can separate two names with a space.
 */
function findPieces(text: string, blocks: Block[]): Piece[] {
  const words = Array.from(text.matchAll(PIECE));
  const names = namesOf(words.map(([word]) => word));
  let block = 0;
  return words.map(({ index, 0: word }, i) => {
    const end = index + word.length;
    while (blocks[block].display.end < end) block++;
    return { start: index, end, block, name: names[i] };
  });
}

// --- Step 3. The key and the choices ---

/** The pieces that a range of text touches, as a run. Null if it touches none. */
function runTouching(range: TextRange, pieces: Piece[]): Run | null {
  const touched = pieceIndices(pieces).filter(i => intersect(pieces[i], range));
  return touched.length ? { first: touched[0], last: touched[touched.length - 1] } : null;
}

function keyRunOf({ role, id, category, display }: KeyNode, pieces: Piece[]): KeyRun | null {
  const run = runTouching(display, pieces);
  return run && { ...run, role, ...(id && { id }), ...(category && { category }) };
}

function findChoices(
  { text, blocks, pieces, key }: Pick<Passage, 'text' | 'blocks' | 'pieces' | 'key'>, pick: PickRule,
): (Run & TextRange)[] {
  // A run with its text range: from its first piece through its last, with no
  // punctuation around them.
  const bare = ({ first, last }: Run) =>
    ({ first, last, start: pieces[first].start, end: pieces[last].end });
  switch (pick) {
    case 'piece': return pieceIndices(pieces).map(i => bare({ first: i, last: i }));
    // Disjoint and ascending, as choices must be: the grammar reports nested brackets.
    case 'bracketed': return key.map(bare);
    case 'block': return stretches(blocks.map(block => block.display), pieces, text);
    case 'between-cuts': return stretches(blocks.flatMap(betweenCuts), pieces, text);
  }
}

/**
 * The ranges of a block between its cuts: authored § marks and line breaks.
 * TODO(later): stretches found by a sentence splitter or an author's pattern.
 */
function betweenCuts(block: Block): TextRange[] {
  const cuts = nodesIn([block]).filter(node => node.type === 'cut' || node.type === 'break');
  const starts = [block.display.start, ...cuts.map(cut => cut.display.end)];
  const ends = [...cuts.map(cut => cut.display.start), block.display.end];
  return starts.map((start, i) => ({ start, end: ends[i] }));
}

/**
 * One choice per range. A range with no pieces in it, such as a line holding
 * only "…", is not a choice.
 */
function stretches(ranges: TextRange[], pieces: Piece[], text: string): (Run & TextRange)[] {
  return ranges.flatMap(range => {
    const run = runTouching(range, pieces);
    return run ? [{ ...run, ...withPunctuation(run, range, pieces, text) }] : [];
  });
}

/**
 * The text of a stretch as displayed: from its first piece to its last, plus
 * any punctuation attached to them without a space. `"Really?" she asked.`
 * keeps both quotation marks and the full stop.
 */
function withPunctuation({ first, last }: Run, within: TextRange, pieces: Piece[], text: string): TextRange {
  let { start } = pieces[first];
  let { end } = pieces[last];
  while (start > within.start && text[start - 1].trim()) start--;
  while (end < within.end && text[end].trim()) end++;
  return { start, end };
}

/**
 * A choice's role, from the key runs it touches. If any is required, the
 * choice is required; otherwise if any is a decoy, it is a decoy. It is
 * optional only if optional runs cover every one of its pieces. Otherwise it
 * is neutral.
 *
 * A choice that mixes required text with text outside the key also comes out
 * as `required` here. That is an authoring error, which
 * validation.checkChoices() reports.
 */
function roleOf(choice: Run, key: KeyRun[]): Choice['role'] {
  const touching = key.filter(run => meet(run, choice));
  if (touching.some(run => run.role === 'required')) return 'required';
  if (touching.some(run => run.role === 'decoy')) return 'decoy';
  return isCovered(choice, touching) ? 'optional' : 'neutral';
}
