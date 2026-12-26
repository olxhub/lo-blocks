// packages/shared/components/blocks/language-arts/TextSelection/validation.ts
//
// Finds the mistakes in an AuthoredSource that the grammar
// (textSelection.pegjs) cannot detect. The grammar rejects malformed syntax,
// such as a bracket that never closes. The checks in this file need the
// Tokens and SelectableSpans that passage.ts computes. (Terms: model.ts.)
// Two examples:
//
//   The mo[on rose].
//     A bracket opens inside a word. Only whole words can be selected.
//
//   pick="block":  The [moon] rose over the hill.
//     One click selects the whole paragraph, which is required text together
//     with text that counts against the learner. No LearnerSelection could be right.
//
// validate() returns a list of Diagnostic objects, each with the range of
// the AuthoredSource that it concerns. If any Diagnostic is an error,
// passage.buildActivity() returns no Activity and the content load
// fails, so no learner sees a DisplayText whose answer key is wrong.
// validate() changes nothing in the Passage that it checks.
//
// Each Diagnostic's message is written for authors, and says how to correct
// the mistake.

import {
  intersect, isCovered, meet, nodesIn, NOWHERE, type AuthoredSourceRange, type Diagnostic,
  type InlineNode, type KeyNode, type Passage, type SyntaxTree,
} from './model';

// Makers of diagnostics: error(code, message, source), warning(...).
const problem = (severity: Diagnostic['severity']) =>
  (code: string, message: string, source: AuthoredSourceRange): Diagnostic => ({ severity, code, message, source });
export const error = problem('error');
const warning = problem('warning');

/**
 * Every problem with the Passage.
 *
 * `keyNodes` are the tree nodes the key was built from. The Passage's key no
 * longer knows where in the source each KeySpan was written; the nodes do, and a
 * diagnostic has to point there.
 *
 * `tree` is null when the DisplayText is another block's text (target=), which
 * has no rules or feedback to check.
 */
export function validate(passage: Passage, keyNodes: KeyNode[], tree: SyntaxTree | null): Diagnostic[] {
  return [
    ...checkTokens(passage, keyNodes),
    ...checkKey(passage, keyNodes),
    ...checkSelectableSpans(passage, keyNodes),
    ...checkPick(passage, tree?.passage ?? null),
    ...(tree ? checkFeedback(tree, keyNodes) : []),
  ];
}

/**
 * Whether the bracketed node contains a word. Passage.key holds exactly the
 * nodes that do, in the same order, which is how checkSelectableSpans() pairs a
 * KeySpan with its node.
 */
const hasWords = ({ tokens }: Passage, { display }: KeyNode) =>
  tokens.some(token => intersect(token, display));

/** A cut, or the start or end of a bracket, that falls inside a word. */
function checkTokens({ displayText, textBlocks, tokens }: Passage, keyNodes: KeyNode[]): Diagnostic[] {
  const tokenSplitAt = (offset: number) =>
    tokens.find(({ start, end }) => start < offset && offset < end);
  const check = (node: InlineNode, offsets: number[]) => {
    const [token] = offsets.flatMap(offset => tokenSplitAt(offset) ?? []);
    if (!token) return [];
    const word = displayText.slice(token.start, token.end);
    return [error(
      'split-token',
      `This falls inside "${word}", which can only be selected whole.`,
      node.source,
    )];
  };
  const cuts = nodesIn(textBlocks).filter(node => node.type === 'cut');
  return [
    ...cuts.flatMap(node => check(node, [node.display.start])),
    ...keyNodes.flatMap(node => check(node, [node.display.start, node.display.end])),
  ];
}

/** Each KeySpan by itself: its SpanId, its Category, and whether it has words. */
function checkKey(passage: Passage, keyNodes: KeyNode[]): Diagnostic[] {
  const { categories } = passage;
  return keyNodes.flatMap((node, i) => {
    const { id, category, role, source } = node;
    const found: Diagnostic[] = [];
    if (id && keyNodes.findIndex(other => other.id === id) < i) {
      found.push(error('duplicate-span-id', `The ID "${id}" is already used in this passage.`, source));
    }
    if (category && !categories.includes(category)) {
      found.push(error(
        'undeclared-category',
        `"${category}" is not one of the categories in categories="${categories.join(', ')}".`,
        source,
      ));
    }
    if (!hasWords(passage, node)) {
      // A required KeySpan without words could never be found. The others are inert.
      const report = role === 'required' ? error : warning;
      found.push(report(
        'empty-span',
        'There are no words in these brackets, so this cannot be selected. ' +
        'Punctuation needs no brackets.',
        source,
      ));
    }
    return found;
  });
}

/**
 * Required SelectableSpans that no LearnerSelection could get right: see the
 * pick="block" example at the top. Each problem is reported once per
 * SelectableSpan, however many KeySpans are in it.
 */
function checkSelectableSpans(passage: Passage, keyNodes: KeyNode[]): Diagnostic[] {
  const { selectableSpans, key } = passage;
  // nodes[i] is where key[i] was written.
  const nodes = keyNodes.filter(node => hasWords(passage, node));
  return selectableSpans.filter(selectable => selectable.role === 'required').flatMap(selectable => {
    const touching = key.flatMap((keySpan, i) =>
      (meet(keySpan, selectable) ? [{ ...keySpan, source: nodes[i].source }] : []));
    const required = touching.filter(keySpan => keySpan.role === 'required');
    const [first, ...others] = required.filter(keySpan => keySpan.category);
    const conflict = others.find(keySpan => keySpan.category !== first.category);
    const found: Diagnostic[] = [];
    if (!isCovered(selectable, touching.filter(keySpan => keySpan.role !== 'decoy'))) {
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

/**
 * Whether the Passage suits its pick= rule. `authored` is null for another
 * block's text (target=), which is allowed to be empty: the learner may not
 * have written anything yet.
 */
function checkPick({ textBlocks, pick, tokens, key }: Passage, authored: SyntaxTree['passage']): Diagnostic[] {
  const [cut] = nodesIn(textBlocks).filter(node => node.type === 'cut');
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
  if (authored && !tokens.length && !noBrackets) {
    found.push(error('empty-passage', 'The passage has nothing to select.', authored.source));
  }
  return found;
}

/** Feedback rules that can never apply, and notes for SpanIds that do not exist. */
function checkFeedback({ rules, feedback }: SyntaxTree, keyNodes: KeyNode[]): Diagnostic[] {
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
      'unknown-span-id',
      `Nothing in the passage has the ID "${id}", so this feedback would never appear.`,
      source,
    ))),
  ];
}
