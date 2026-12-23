// packages/shared/components/blocks/language-arts/TextSelection/passage.ts
//
// Source -> tree (textSelection.pegjs) -> activity, the one model of the
// renderer and the graders:
//
//   blocks -> display text -> pieces -> choices, with roles from the key
//
// What is wrong with the result is validation.ts's to say.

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

/** Syntax only. Never throws: mistakes become diagnostics. */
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
 * A string `source` is the text of another OLX block (target=): paragraphs, no
 * key. `activity` is null on any error. The parser's diagnostics are not included.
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

// --- Tree ---

/** Blank lines separate paragraphs. Everything else is literal, "§" included. */
function treeOfText(text: string): Tree {
  // Line ends as NewLine in the grammar.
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
 * The display text, and the blocks with their ranges in it. Runs of spaces
 * collapse, and go at line edges, so that "One. § Two." has a single space.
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

// --- Pieces ---
//
// A piece is what a reader would point at as one thing; punctuation,
// whitespace and emoji are not pieces. Stored addresses name words, so a
// change here can orphan answers: hence explicit regexes, not Intl.Segmenter,
// whose output varies by runtime.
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
 * Disjoint, non-empty, ascending. None contains whitespace, which address.ts
 * relies on, so none crosses a block.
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

// --- Choices ---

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
  // A run as displayed without the punctuation around it.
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

/** TODO(later): stretches found by a sentence splitter or an author's pattern. */
function betweenCuts(block: Block): TextRange[] {
  const cuts = nodesIn([block]).filter(node => node.type === 'cut' || node.type === 'break');
  const starts = [block.display.start, ...cuts.map(cut => cut.display.end)];
  const ends = [...cuts.map(cut => cut.display.start), block.display.end];
  return starts.map((start, i) => ({ start, end: ends[i] }));
}

/** A stretch without pieces, such as a line holding only "…", is not a choice. */
function stretches(ranges: TextRange[], pieces: Piece[], text: string): (Run & TextRange)[] {
  return ranges.flatMap(range => {
    const run = runTouching(range, pieces);
    return run ? [{ ...run, ...withPunctuation(run, range, pieces, text) }] : [];
  });
}

/** From the first piece to the last, and what is attached to them without a space. */
function withPunctuation({ first, last }: Run, within: TextRange, pieces: Piece[], text: string): TextRange {
  let { start } = pieces[first];
  let { end } = pieces[last];
  while (start > within.start && text[start - 1].trim()) start--;
  while (end < within.end && text[end].trim()) end++;
  return { start, end };
}

/**
 * Required wins over decoy, which wins over optional; and optional runs must
 * cover every piece. Required text mixed with text outside the key is still
 * `required`: checkChoices() rejects it.
 */
function roleOf(choice: Run, key: KeyRun[]): Choice['role'] {
  const touching = key.filter(run => meet(run, choice));
  if (touching.some(run => run.role === 'required')) return 'required';
  if (touching.some(run => run.role === 'decoy')) return 'decoy';
  return isCovered(choice, touching) ? 'optional' : 'neutral';
}
