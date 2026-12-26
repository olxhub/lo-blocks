// packages/shared/components/blocks/language-arts/TextSelection/passage.ts
//
// Converts an authored source into an Activity object. (Terms: model.ts.)
//
//   authored source  --parse()-->  syntax tree  --buildActivity()-->  Activity
//
// parse() runs the grammar (textSelection.pegjs). buildActivity() computes
// three things from the syntax tree, each from the one before:
//
//   1. Display text      The text to select in, without its markup.
//   2. Tokens            The words of the display text.
//   3. Selectable spans  What one click selects, which depends on the OLX
//                        attribute pick=. Each selectable span gets a role
//                        from the answer key.
//
// buildActivity() then passes the result to validation.ts. The React
// components and the graders read only the Activity object. None of them
// reads the authored source.
//
// Example. The second section of an authored source is
//
//   [Feedback helps.] § Praise *alone* does not.
//
//   display text   "Feedback helps. Praise alone does not."
//   tokens         Feedback, helps, Praise, alone, does, not
//   key            one required key span: tokens 0-1
//   selectable spans, by pick=
//     piece          six, one per token; the first two are required
//     between-cuts   "Feedback helps." (required), "Praise alone does not."
//     bracketed      "Feedback helps", and nothing else can be selected
//     block          the whole paragraph. That mixes required text with
//                    other text, so validation refuses it.
//
// buildActivity() builds the Passage object even when the authored source
// makes no sense. validation.ts then reports what is wrong, and
// buildActivity() returns no Activity object if any report is an error.

import * as grammar from './_textSelectionParser';
import { generateTokenIds } from './ids';
import {
  intersect, isCovered, isKey, meet, nodesIn, NOWHERE, tokenIndices, type Activity,
  type Diagnostic, type InlineNode, type KeyNode, type KeySpan, type LeafNode, type Passage,
  type PassageOptions, type PickRule, type SelectableSpan, type TextBlock, type DisplayTextRange,
  type Token, type TokenSpan, type SyntaxTree, type Unplaced,
} from './model';
import { error, validate } from './validation';

/**
 * Source to tree: syntax only. An author's mistakes never throw: they come
 * back as diagnostics, with as much of the tree as could be read.
 */
export function parse(source: string): { tree: SyntaxTree; diagnostics: Diagnostic[] } {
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
export function buildActivity(source: SyntaxTree | string, options: PassageOptions):
  { activity: Activity | null; diagnostics: Diagnostic[] } {
  const tree = typeof source === 'string' ? treeOfText(source) : source;
  const { displayText, textBlocks } = layOut(tree.passage?.textBlocks ?? []);
  const tokens = tokenize(displayText, textBlocks);
  const keyNodes = nodesIn(textBlocks).filter(isKey);
  const key = keyNodes.flatMap(node => keySpanOf(node, tokens) ?? []);
  const selectableSpans = findSelectableSpans({ displayText, textBlocks, tokens, key }, options.pick)
    .map(selectable => ({ ...selectable, role: roleOf(selectable, key) }));
  const passage: Passage = {
    displayText, textBlocks, pick: options.pick, tokens, selectableSpans, key, categories: options.categories,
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
function treeOfText(text: string): SyntaxTree {
  // The same line endings as the grammar's NewLine rule accepts.
  const paragraphs = text.replace(/\r\n?/g, '\n').split(/\n(?:[ \t]*\n)+/);
  const textBlocks = paragraphs.map((paragraph): Unplaced<TextBlock> => ({
    type: 'paragraph',
    source: NOWHERE,
    children: paragraph.split('\n').flatMap((value, i): Unplaced<InlineNode>[] => [
      ...(i > 0 ? [{ type: 'break' as const, source: NOWHERE }] : []),
      { type: 'text', value, source: NOWHERE },
    ]),
  }));
  return { prompt: '', passage: { textBlocks, source: NOWHERE }, rules: [], feedback: [] };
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
function layOut(textBlocks: Unplaced<TextBlock>[]): { displayText: string; textBlocks: TextBlock[] } {
  let displayText = '';
  const placed = textBlocks.map(textBlock => {
    const leaves = nodesIn([textBlock]).filter(isLeaf) as Unplaced<LeafNode>[];
    // A text block of only images adds nothing, not even a separator.
    const visible = leaves.some(leaf => leaf.type === 'text' && leaf.value.trim());
    if (visible && displayText) displayText += '\n\n';
    const start = displayText.length;
    const ranges = new Map<unknown, DisplayTextRange>();
    const strings = visible ? displayStrings(leaves) : leaves.map(() => '');
    leaves.forEach((leaf, i) => {
      ranges.set(leaf, { start: displayText.length, end: displayText.length + strings[i].length });
      displayText += strings[i];
    });
    return place(textBlock, start, ranges) as TextBlock;
  });
  return { displayText, textBlocks: placed };
}

/** What each leaf of a text block adds to the display text. */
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
  node: Unplaced<TextBlock> | Unplaced<InlineNode>, at: number, ranges: Map<unknown, DisplayTextRange>,
): TextBlock | InlineNode {
  if (!('children' in node)) return { ...node, display: ranges.get(node)! } as InlineNode;
  let end = at;
  const children = node.children.map(child => {
    const placed = place(child, end, ranges) as InlineNode;
    end = placed.display.end;
    return placed;
  });
  return { ...node, children, display: { start: at, end } } as TextBlock | InlineNode;
}

// --- Step 2. Tokens ---
//
// A token is what a reader would point at as one thing: a word, a number, a
// URL. Punctuation, whitespace and emoji are not tokens.
//
// Stored answers refer to tokens by IDs, which are generated from their text
// (ids.ts). So if these rules split a passage differently, the IDs in existing
// answers no longer refer to the same tokens, or to any. That is why
// the rules are explicit regexes and not Intl.Segmenter, whose output varies
// between browsers and Node versions.
//
// TODO(later): Chinese, Japanese and Thai need another rule: here an unspaced
// run of text is one token.

// A URL or DOI is one token. It ends in a letter, digit or slash, which leaves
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

const TOKEN = new RegExp(
  [URL_PATTERN, DOI_PATTERN, INITIALISM_PATTERN, WORD_PATTERN].join('|'),
  'gu',
);

/**
 * The tokens of the display text, in order. They do not overlap and none is
 * empty. None contains whitespace, so none crosses a text block.
 */
function tokenize(displayText: string, textBlocks: TextBlock[]): Token[] {
  const words = Array.from(displayText.matchAll(TOKEN));
  const ids = generateTokenIds(words.map(([word]) => word));
  let textBlock = 0;
  return words.map(({ index, 0: word }, i) => {
    const end = index + word.length;
    while (textBlocks[textBlock].display.end < end) textBlock++;
    return { start: index, end, textBlock, id: ids[i] };
  });
}

// --- Step 3. The key and the selectable spans ---

/** The tokens that a range of text touches, as a token span. Null if it touches none. */
function spanTouching(range: DisplayTextRange, tokens: Token[]): TokenSpan | null {
  const touched = tokenIndices(tokens).filter(i => intersect(tokens[i], range));
  return touched.length ? { first: touched[0], last: touched[touched.length - 1] } : null;
}

function keySpanOf({ role, id, category, display }: KeyNode, tokens: Token[]): KeySpan | null {
  const tokenSpan = spanTouching(display, tokens);
  return tokenSpan && { ...tokenSpan, role, ...(id && { id }), ...(category && { category }) };
}

function findSelectableSpans(
  { displayText, textBlocks, tokens, key }: Pick<Passage, 'displayText' | 'textBlocks' | 'tokens' | 'key'>, pick: PickRule,
): (TokenSpan & DisplayTextRange)[] {
  // A token span with its text range: from its first token through its last,
  // with no punctuation around them.
  const bare = ({ first, last }: TokenSpan) =>
    ({ first, last, start: tokens[first].start, end: tokens[last].end });
  // 'piece' and 'block' are pick= values as authors write them: a token and
  // a text block (PickRule in model.ts).
  switch (pick) {
    case 'piece': return tokenIndices(tokens).map(i => bare({ first: i, last: i }));
    // Disjoint and ascending, as selectable spans must be: the grammar reports
    // nested brackets.
    case 'bracketed': return key.map(bare);
    case 'block': return stretches(textBlocks.map(textBlock => textBlock.display), tokens, displayText);
    case 'between-cuts': return stretches(textBlocks.flatMap(betweenCuts), tokens, displayText);
  }
}

/**
 * The ranges of a text block between its cuts: authored § marks and line breaks.
 * TODO(later): stretches found by a sentence splitter or an author's pattern.
 */
function betweenCuts(textBlock: TextBlock): DisplayTextRange[] {
  const cuts = nodesIn([textBlock]).filter(node => node.type === 'cut' || node.type === 'break');
  const starts = [textBlock.display.start, ...cuts.map(cut => cut.display.end)];
  const ends = [...cuts.map(cut => cut.display.start), textBlock.display.end];
  return starts.map((start, i) => ({ start, end: ends[i] }));
}

/**
 * One selectable span per range. A range with no tokens in it, such as a line
 * holding only "…", is not a selectable span.
 */
function stretches(ranges: DisplayTextRange[], tokens: Token[], displayText: string): (TokenSpan & DisplayTextRange)[] {
  return ranges.flatMap(range => {
    const tokenSpan = spanTouching(range, tokens);
    return tokenSpan
      ? [{ ...tokenSpan, ...withPunctuation(tokenSpan, range, tokens, displayText) }]
      : [];
  });
}

/**
 * The text of a stretch as displayed: from its first token to its last, plus
 * any punctuation attached to them without a space. `"Really?" she asked.`
 * keeps both quotation marks and the full stop.
 */
function withPunctuation({ first, last }: TokenSpan, within: DisplayTextRange, tokens: Token[], displayText: string): DisplayTextRange {
  let { start } = tokens[first];
  let { end } = tokens[last];
  while (start > within.start && displayText[start - 1].trim()) start--;
  while (end < within.end && displayText[end].trim()) end++;
  return { start, end };
}

/**
 * A selectable span's role, from the key spans it touches. If any is required,
 * the selectable span is required; otherwise if any is a decoy, it is a decoy.
 * It is optional only if optional key spans cover every one of its tokens.
 * Otherwise it is neutral.
 *
 * A selectable span that mixes required text with neutral or decoy text also
 * comes out as `required` here. That is an authoring error, which
 * validation.checkSelectableSpans() reports.
 */
function roleOf(selectable: TokenSpan, key: KeySpan[]): SelectableSpan['role'] {
  const touching = key.filter(keySpan => meet(keySpan, selectable));
  if (touching.some(keySpan => keySpan.role === 'required')) return 'required';
  if (touching.some(keySpan => keySpan.role === 'decoy')) return 'decoy';
  return isCovered(selectable, touching) ? 'optional' : 'neutral';
}
