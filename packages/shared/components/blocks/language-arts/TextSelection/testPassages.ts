// packages/shared/components/blocks/language-arts/TextSelection/testPassages.ts
//
// Shared by the tests of the pure modules.

import { expect } from 'vitest';
import { buildActivity, parse } from './passage';
import type {
  Activity, AuthoredSourceRange, DisplayTextRange, Passage, PassageOptions, PickRule,
  SelectableSpanIndex, SpanId, TokenIndex,
} from './model';

export function build(body: string, pick: PickRule = 'piece', categories: string[] = []) {
  const { tree, diagnostics: syntax } = parse(`Prompt\n---\n${body}`);
  const { activity, diagnostics } = buildActivity(tree, { pick, categories });
  return { activity, diagnostics: [...syntax, ...diagnostics] };
}

export function activityFrom(body: string, pick?: PickRule, categories?: string[]): Activity {
  const { activity, diagnostics } = build(body, pick, categories);
  expect(diagnostics).toEqual([]);
  return activity!;
}

export const passageOf = (...args: Parameters<typeof activityFrom>): Passage =>
  activityFrom(...args).passage;

export const tokenTexts = ({ displayText, tokens }: Passage) =>
  tokens.map(({ start, end }) => displayText.slice(start, end));
export const selectableTexts = ({ displayText, selectableSpans }: Passage) =>
  selectableSpans.map(({ start, end }) => displayText.slice(start, end));

/** A StoredSpan from one SpanId through another, by default the same one. */
export const at = (first: string, last = first) => ({ first, last });

const LEARNER_TEXT = 'I tried § it.\nThen I tried 3.5 more [times].\r\n\r\n \nIt worked, it did.';

const plain = (text: string, options: PassageOptions) =>
  buildActivity(text, options).activity!.passage;

/**
 * Repeated words, words that end like an occurrence ("3.5"), SpanIds, line breaks,
 * TextBlocks, categories: everything that SpanIds and a LearnerSelection depend on.
 */
export const PASSAGES: [string, Passage][] = [
  ['repeats', passageOf(
    'I went home, then went out. went\nwent went.\n\nThen [went|went] Went 3.5 to 3.5 and v1.2, 3.5.',
  )],
  ['normalization', passageOf('\u00e9 e\u0301 \u00e9t\u00e9 [e\u0301te\u0301|e] \u00e9')],
  ['categories', passageOf(
    '# The sky\nThe [sky|s:claim] is [blue|:evidence], the {sky}\nis ~~blue~~.',
    'piece',
    ['claim', 'evidence', 'other'],
  )],
  ['cuts', passageOf(
    '“One,” she said. § [Two two|b:x] § two\ntwo § …\n\n- Three § [three|:y] § four',
    'between-cuts',
    ['x', 'y'],
  )],
  ['text blocks', passageOf(
    '# Talk\n[**Ada:**\nWhy? Why?|ada]\n\nBen: Why?\n> Why?\n>\n> Why not?',
    'block',
  )],
  ['bracketed', passageOf(
    'I [went] [home|h] to the ~~right~~ {right home}, home\n[I went].',
    'bracketed',
  )],
  ['learner text', plain(LEARNER_TEXT, { pick: 'piece', categories: [] })],
  ['learner text by line', plain(LEARNER_TEXT, { pick: 'between-cuts', categories: ['a', 'b'] })],
  ['nothing', plain(' \n\n ', { pick: 'piece', categories: ['a'] })],
];

/** Deterministic pseudo-random integers below `n` (mulberry32). */
export function randomizer(seed: number): (n: number) => number {
  let a = seed;
  return n => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
}

// --- What the types refuse ---
//
// Here and not in a *.test.ts file: tsc checks this one, and fails if any
// line below starts to compile.

export function refusedByTheTypes(token: TokenIndex, inSource: AuthoredSourceRange) {
  // @ts-expect-error an index into Tokens is not an index into selectableSpans
  const selectable: SelectableSpanIndex = token;
  // @ts-expect-error a range of the source is not a range of the DisplayText
  const inDisplay: DisplayTextRange = inSource;
  // @ts-expect-error text is not a SpanId, even if it is spelled like one
  const id: SpanId = '#went.1';
  return [selectable, inDisplay, id];
}
