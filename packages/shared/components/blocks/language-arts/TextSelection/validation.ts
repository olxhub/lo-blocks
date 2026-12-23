// packages/shared/components/blocks/language-arts/TextSelection/validation.ts
//
// What is wrong with a passage as authored: whatever depends on words and
// choices, which the grammar cannot see.
//
//   validate(passage, keyNodes, tree) -> diagnostics
//
// The passage carries its options (pick, categories). `keyNodes` are what the
// key was built from, for the place in the source to point at. Nothing here
// changes the model; passage.buildActivity() withholds it on an error.

import { intersect, isCovered, meet } from './ranges';
import { nodesIn, NOWHERE, type KeyNode } from './tree';
import type { Diagnostic, InlineNode, Passage, SourceRange, Tree } from './types';

const problem = (severity: Diagnostic['severity']) =>
  (code: string, message: string, source: SourceRange): Diagnostic => ({ severity, code, message, source });
export const error = problem('error');
const warning = problem('warning');

/** `tree` is null for the text of another OLX block, which has no rules or feedback. */
export function validate(passage: Passage, keyNodes: KeyNode[], tree: Tree | null): Diagnostic[] {
  return [
    ...checkPieces(passage, keyNodes),
    ...checkKey(passage, keyNodes),
    ...checkChoices(passage, keyNodes),
    ...checkPick(passage, tree?.passage ?? null),
    ...(tree ? checkFeedback(tree, keyNodes) : []),
  ];
}

/** Has the node any word in it? Then it is one of Passage.key, in the same order. */
const hasWords = ({ pieces }: Passage, { display }: KeyNode) =>
  pieces.some(piece => intersect(piece, display));

function checkPieces({ text, blocks, pieces }: Passage, keyNodes: KeyNode[]): Diagnostic[] {
  const pieceSplitAt = (offset: number) =>
    pieces.find(({ start, end }) => start < offset && offset < end);
  const check = (node: InlineNode, offsets: number[]) => {
    const [piece] = offsets.flatMap(offset => pieceSplitAt(offset) ?? []);
    if (!piece) return [];
    const word = text.slice(piece.start, piece.end);
    return [error(
      'split-piece',
      `This falls inside "${word}", which can only be selected whole.`,
      node.source,
    )];
  };
  const cuts = nodesIn(blocks).filter(node => node.type === 'cut');
  return [
    ...cuts.flatMap(node => check(node, [node.display.start])),
    ...keyNodes.flatMap(node => check(node, [node.display.start, node.display.end])),
  ];
}

function checkKey(passage: Passage, keyNodes: KeyNode[]): Diagnostic[] {
  const { categories } = passage;
  return keyNodes.flatMap((node, i) => {
    const { id, category, role, source } = node;
    const found: Diagnostic[] = [];
    if (id && keyNodes.findIndex(other => other.id === id) < i) {
      found.push(error('duplicate-id', `The ID "${id}" is already used in this passage.`, source));
    }
    if (category && !categories.includes(category)) {
      found.push(error(
        'undeclared-category',
        `"${category}" is not one of the categories in categories="${categories.join(', ')}".`,
        source,
      ));
    }
    if (!hasWords(passage, node)) {
      // A required run without words could never be found. The others are inert.
      const report = role === 'required' ? error : warning;
      found.push(report(
        'empty-run',
        'There are no words in these brackets, so this cannot be selected. ' +
        'Punctuation needs no brackets.',
        source,
      ));
    }
    return found;
  });
}

/** Each problem once per choice, however many runs are in it. */
function checkChoices(passage: Passage, keyNodes: KeyNode[]): Diagnostic[] {
  const { choices, key } = passage;
  const nodes = keyNodes.filter(node => hasWords(passage, node)); // one for each of `key`
  return choices.filter(choice => choice.role === 'required').flatMap(choice => {
    const touching = key.flatMap((run, i) =>
      (meet(run, choice) ? [{ ...run, source: nodes[i].source }] : []));
    const required = touching.filter(run => run.role === 'required');
    const [first, ...others] = required.filter(run => run.category);
    const conflict = others.find(run => run.category !== first.category);
    const found: Diagnostic[] = [];
    if (!isCovered(choice, touching.filter(run => run.role !== 'decoy'))) {
      found.push(error(
        'unanswerable',
        'One click selects this required text together with text that counts against the ' +
        'learner, so no answer could be fully right. Bracket all of it, or cut around it ' +
        'with "§".',
        required[0].source,
      ));
    }
    if (conflict) {
      found.push(error(
        'two-categories',
        'One click selects this together with text required in another category, but a ' +
        'selection has only one category. Cut between them with "§".',
        conflict.source,
      ));
    }
    return found;
  });
}

/** `authored` is null for the text of another OLX block, which may well be empty. */
function checkPick({ blocks, pick, pieces, key }: Passage, authored: Tree['passage']): Diagnostic[] {
  const [cut] = nodesIn(blocks).filter(node => node.type === 'cut');
  const noBrackets = pick === 'bracketed' && !key.length;
  const found: Diagnostic[] = [];
  if (cut && pick !== 'between-cuts') {
    found.push(warning(
      'ignored-cut',
      `"§" has no effect when pick="${pick}". Use pick="between-cuts", or write "\\§" to show it.`,
      cut.source,
    ));
  }
  if (noBrackets) {
    found.push(error(
      'no-brackets',
      'pick="bracketed" needs something in brackets: [required], {optional} or ~~decoy~~.',
      authored?.source ?? NOWHERE,
    ));
  }
  if (authored && !pieces.length && !noBrackets) {
    found.push(error('empty-passage', 'The passage has nothing to select.', authored.source));
  }
  return found;
}

function checkFeedback({ rules, feedback }: Tree, keyNodes: KeyNode[]): Diagnostic[] {
  const fallback = rules.findIndex(rule => !rule.conditions.length);
  const known = new Set(keyNodes.map(node => node.id));
  const unreachable = fallback < 0 ? [] : rules.slice(fallback + 1);
  return [
    ...unreachable.map(({ source }) => warning(
      'unreachable-rule',
      'This rule is never used: an earlier rule has no condition, so it always holds.',
      source,
    )),
    ...feedback.flatMap(({ ids, source }) => ids.filter(id => !known.has(id)).map(id => error(
      'unknown-id',
      `Nothing in the passage has the ID "${id}", so this feedback would never appear.`,
      source,
    ))),
  ];
}
