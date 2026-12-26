// packages/shared/components/blocks/language-arts/TextSelection/grading.test.ts
import { describe, expect, it } from 'vitest';
import {
  answerRanges, computeStats, correctSelection, scoreOf, SCORING, type Stats,
} from './grading';
import { decode, isSelected, selectedRanges, setRange, type LearnerSelection } from './selection';
import { activityFrom, at, passageOf, PASSAGES, randomizer } from './testPassages';
import { gradeCount } from './TextSelectionCountGrader';
import TextSelectionGrader, { gradeSelections } from './TextSelectionGrader';
import type { Activity, Passage } from './model';

const NONE: LearnerSelection = new Set();
/** In place of a translation: the key and its counts. */
const t = (key: string, { found, required, errors }: Stats) => `${key} ${found}/${required}/${errors}`;
const grade = (activity: Activity, spans: unknown) => gradeSelections(activity, spans, 'rightMinusWrong', 1, t);
/** One StoredSpan for each of the given Token SpanIds. */
const words = (list: string) => list.split(' ').filter(Boolean).map(word => at(`#${word}`));

describe('the correct answer', () => {
  it.each(PASSAGES)('is fully right, and only what is required: %s', (_, passage) => {
    const selection = correctSelection(passage);
    const { found, required, errors } = computeStats(passage, selection);
    expect([found, errors]).toEqual([required, 0]);
    passage.selectableSpans.forEach(({ role }, i) => expect(isSelected(selection, i)).toBe(role === 'required'));
  });

  it.each([
    // Its neighbour's Category is not required of "Dogs", so they are two.
    ['[Dogs] [bark|:noun]', [['Dogs', ''], ['bark', 'noun']]],
    ['[Dogs] [bark|:verb]', [['Dogs', ''], ['bark', 'verb']]],
    ['[Dogs|:noun] [bark|:noun]', [['Dogs bark', 'noun']]],
    ['[Dogs] [bark] {loudly}', [['Dogs bark', '']]],
  ])('of %s', (body, expected) => {
    const passage = passageOf(body, 'piece', ['noun', 'verb']);
    expect(selectedRanges(passage, correctSelection(passage)).map(({ text, category }) => [text, category])).toEqual(expected);
  });
});

describe('the answer by role', () => {
  const roles = (passage: Passage) => answerRanges(passage).map(({ text, role, category }) => [text, role, category]);

  it('names required, optional and decoy text in passage order, and nothing neutral', () => {
    expect(roles(passageOf('{The patient} [tutor] waited\nwith ~~a hint~~ {here}.'))).toEqual([
      ['The patient', 'optional', ''], ['tutor', 'required', ''], ['a hint', 'decoy', ''], ['here', 'optional', ''],
    ]);
  });

  it('gives a category only to what requires one', () => {
    expect(roles(passageOf('[Dogs|:noun] {really|:verb} ~~bark|:noun~~', 'piece', ['noun', 'verb']))).toEqual([
      ['Dogs', 'required', 'noun'], ['really', 'optional', ''], ['bark', 'decoy', ''],
    ]);
  });

  it('is by selectable spans: a stretch has the role that grading gives it', () => {
    expect(roles(passageOf('One ~~two~~ {three} § {four} § [five] § six', 'between-cuts'))).toEqual([
      ['One two three', 'decoy', ''], ['four', 'optional', ''], ['five', 'required', ''],
    ]);
  });

  it.each(PASSAGES)('covers every selectable span of the key once, and agrees with correctSelection: %s', (_, passage) => {
    const ranges = answerRanges(passage);
    ranges.slice(1).forEach(({ start }, i) => expect(start).toBeGreaterThanOrEqual(ranges[i].end));
    passage.selectableSpans.forEach(({ role }, i) =>
      expect(ranges.find(({ from, to }) => from <= i && i <= to)?.role).toBe(role === 'neutral' ? undefined : role));
    expect(ranges.filter(({ role }) => role === 'required')).toEqual(
      selectedRanges(passage, correctSelection(passage)).map(range => ({ ...range, role: 'required' })));
  });

  it.each(['ar', 'en', 'es', 'pl', 'zh'])('has a word for optional and for decoy in %s', async locale => {
    const { answerOptional, answerDecoy } = (await import(`./i18n/${locale}.json`)).default;
    expect(answerOptional && answerDecoy && answerOptional !== answerDecoy).toBe(true);
  });
});

describe('statistics, score and feedback', () => {
  const activity = activityFrom([
    '{The} [old dog|who] slept while a ~~cat|cat~~ ran past the [barn|where].',
    '---',
    'all: Both.',
    'found=1, errors=0: One so far.',
    'errors>1: Too many.',
    ': Look again.',
    '---',
    'who & where: A noun phrase.',
    'cat: Not the cat.',
  ].join('\n'));

  it.each([
    // selection, found, errors, correct, score, message
    ['old dog barn', 2, 0, 'correct', 1, 'Both. A noun phrase.'],
    ['The old dog barn', 2, 0, 'correct', 1, 'Both. A noun phrase.'],
    ['old dog', 1, 0, 'partiallyCorrect', 0.5, 'One so far. A noun phrase.'],
    ['old', 0, 0, 'incorrect', 0, 'Look again.'],
    ['The', 0, 0, 'incorrect', 0, 'Look again.'],
    ['old dog barn slept', 2, 1, 'partiallyCorrect', 0.5, 'Look again. A noun phrase.'],
    ['old dog barn slept while', 2, 2, 'incorrect', 0, 'Too many. A noun phrase.'],
    ['old dog barn cat', 2, 1, 'partiallyCorrect', 0.5, 'Look again. A noun phrase. Not the cat.'],
  ])('%s', (list, found, errors, correct, points, message) => {
    expect(computeStats(activity.passage, decode(activity.passage, words(list)))).toMatchObject({ required: 2, found, errors });
    expect(grade(activity, words(list))).toEqual({ correct, score: points, message });
  });

  it('is unsubmitted when nothing is selected, or only what is not in the passage', () => {
    for (const stored of [undefined, [], words('zebra'), [1, 2]]) {
      expect(grade(activity, stored)).toEqual({ correct: 'unsubmitted', message: '' });
    }
  });

  it('counts selected selectable spans, apart from what they are worth', () => {
    expect(computeStats(activity.passage, decode(activity.passage, words('The')))).toEqual({
      selected: 1, required: 2, found: 0, errors: 0, notedIds: [],
    });
  });
});

it('does not grade a passage without required key spans, but still gives feedback', () => {
  const activity = activityFrom('Pick any word.\n---\nfound=0: Noted.');
  expect(scoreOf(computeStats(activity.passage, NONE), 'rightMinusWrong', 1)).toBeNull();
  expect(grade(activity, words('any'))).toEqual({ correct: 'unsubmitted', message: 'Noted.' });
});

it('does not grade continuity', () => {
  const activity = activityFrom('{The patient} [tutor] {beside her} waited.');
  for (const list of ['tutor', 'The tutor her', 'The patient tutor beside her']) {
    expect(grade(activity, words(list))).toMatchObject({ correct: 'correct', score: 1 });
  }
});

describe('categories', () => {
  const p = passageOf('[red blue|:claim] [green] plain', 'piece', ['claim', 'evidence']);
  const statsOf = (...spans: [first: string, last: string, category: string][]) =>
    computeStats(p, decode(p, spans.map(([first, last, category]) => ({ first, last, category }))));

  it('a key span with a category is found only in it; one without, in any', () => {
    expect(statsOf(['#red', '#blue', 'claim'], ['#green', '#green', 'evidence'])).toMatchObject({ found: 2, errors: 0 });
    expect(statsOf(['#red', '#blue', 'evidence'])).toMatchObject({ found: 0, errors: 2 });
  });

  it('part of a key span is an error in the wrong category, and nothing in the right one', () => {
    expect(statsOf(['#red', '#red', 'evidence'])).toMatchObject({ found: 0, errors: 1 });
    expect(statsOf(['#red', '#red', 'claim'])).toMatchObject({ found: 0, errors: 0 });
    expect(statsOf(['#red', '#red', 'claim'], ['#blue', '#blue', 'evidence'])).toMatchObject({ found: 0, errors: 1 });
  });

  it('a selectable span stored in both is found, and one error', () => {
    expect(statsOf(['#red', '#blue', 'claim'], ['#red', '#red', 'evidence'])).toMatchObject({ found: 1, errors: 1 });
  });
});

describe('scoring', () => {
  const s = (found: number, errors: number) => ({ selected: 1, required: 4, found, errors, notedIds: [] });

  it.each([
    ['rightMinusWrong', 3, 1, 0.5], ['rightMinusWrong', 1, 3, 0], ['rightMinusWrong', 4, 0, 1],
    ['exact', 4, 0, 1], ['exact', 4, 1, 0], ['exact', 3, 0, 0],
    ['weighted', 3, 2, 0.5], ['weighted', 4, 0, 1], ['weighted', 0, 4, 0],
  ] as const)('%s: found %d, errors %d', (scoring, found, errors, expected) =>
    expect(scoreOf(s(found, errors), scoring, 0.5)).toBe(expected));

  it.each(['Infinity', '1e309', '-1', 'x'])('penalty="%s" is an authoring error', penalty =>
    expect(TextSelectionGrader.attributes!.safeParse({ scoring: 'weighted', penalty }).success).toBe(false));

  it('accepts a penalty of zero or more', () => {
    for (const penalty of ['0', '0.5', '3']) {
      expect(TextSelectionGrader.attributes!.safeParse({ scoring: 'weighted', penalty }).success).toBe(true);
    }
  });

  it('no scoring rewards more wrong text ([a] x y z [b])', () => {
    const p = passageOf('[a] x y z [b]');
    const scores = ['a b', 'a b x', 'a b x z', 'a b x y z'].map(list =>
      scoreOf(computeStats(p, decode(p, words(list))), 'rightMinusWrong', 1));
    expect(scores).toEqual([1, 0.5, 0, 0]);
  });

  it.each(PASSAGES)('is between 0 and 1, and never rises with a wrong selectable span: %s', (_, p: Passage) => {
    const random = randomizer(3);
    const value = p.categories[0] ?? '';
    const wrong = p.selectableSpans.flatMap(({ role }, i) => (role === 'neutral' || role === 'decoy' ? [i] : []));
    for (let n = 0; n < 40; n++) {
      const selection = p.selectableSpans.reduce<LearnerSelection>((m, _selectable, i) => (random(2) ? setRange(p, m, i, i, value) : m), NONE);
      for (const scoring of SCORING) {
        const before = scoreOf(computeStats(p, selection), scoring, 0.3);
        if (before === null) continue;
        expect(before).toBeGreaterThanOrEqual(0);
        expect(before).toBeLessThanOrEqual(1);
        for (const i of wrong.filter(selectable => !isSelected(selection, selectable))) {
          expect(scoreOf(computeStats(p, setRange(p, selection, i, i, value)), scoring, 0.3)).toBeLessThanOrEqual(before);
        }
      }
    }
  });
});

describe('the note of an ID', () => {
  /** The message without the progress summary before it. */
  const notes = (body: string, list: string, categories: string[] = []) => {
    const activity = activityFrom(body, 'piece', categories);
    const spans = words(list).map(span => (categories.length ? { ...span, category: categories[0] } : span));
    return grade(activity, spans).message.replace(/^\S+ \S+ ?/, '');
  };

  it.each([
    ['solar', ''], ['panels', ''], ['solar panels', 'Renewable.'],
  ])('of a required key span is shown only when all of it is selected: %s', (list, note) =>
    expect(notes('[solar panels|solar] help\n---\n---\nsolar: Renewable.', list)).toBe(note));

  it('of a required key span with a category is shown only in that category', () => {
    const body = '[solar panels|solar:b] help\n---\n---\nsolar: Renewable.';
    expect(notes(body, 'solar panels', ['a', 'b'])).toBe('');
    expect(notes(body, 'solar panels', ['b', 'a'])).toBe('Renewable.');
  });

  it.each([
    ['~~coal plants|coal~~ {wind farms|wind} [sun|sun]\n---\n---\ncoal: Fossil.\nwind: Also fine.', 'coal', 'Fossil.'],
    ['~~coal plants|coal~~ {wind farms|wind} [sun|sun]\n---\n---\ncoal: Fossil.\nwind: Also fine.', 'farms', 'Also fine.'],
    // Either qualifies: half of the required one does not, part of the decoy does.
    ['[solar panels|solar] ~~coal plants|coal~~\n---\n---\nsolar & coal: Energy.', 'solar', ''],
    ['[solar panels|solar] ~~coal plants|coal~~\n---\n---\nsolar & coal: Energy.', 'solar plants', 'Energy.'],
    ['[solar panels|solar] ~~coal plants|coal~~\n---\n---\nsolar & coal: Energy.', 'solar panels', 'Energy.'],
  ])('of a decoy or optional key span is shown for any part; of several IDs, when either qualifies: %s / %s', (body, list, note) =>
    expect(notes(body, list)).toBe(note));
});

it('feedback uses the first rule that holds', () => {
  const activity = activityFrom('[a] [b]\n---\nfound>=1, errors<=0: Some.\nall: All.\n---\n');
  expect(grade(activity, words('a b')).message).toBe('Some.');
});

describe('the progress summary', () => {
  it('stands in where no rule holds, and counts errors only if there are any', () => {
    const activity = activityFrom('[a] [b] x y\n---\nall: All.');
    expect(grade(activity, words('a')).message).toBe('foundOfRequired 1/2/0');
    expect(grade(activity, words('a x y')).message).toBe('foundOfRequiredWithErrors 1/2/2');
    expect(grade(activity, words('a b')).message).toBe('All.');
  });

  it('yields to a rule that holds, even one without feedback, and comes before feedback by ID', () => {
    const activity = activityFrom('[a|first] [b] x\n---\nerrors>0:\n---\nfirst: An a.');
    expect(grade(activity, words('a')).message).toBe('foundOfRequired 1/2/0 An a.');
    expect(grade(activity, words('a x')).message).toBe('An a.');
  });

  it('is absent where nothing is required', () => {
    expect(grade(activityFrom('Pick any word.'), words('any')).message).toBe('');
  });

  it.each(['ar', 'en', 'es', 'pl', 'zh'])('has both lines in %s', async locale => {
    const strings = (await import(`./i18n/${locale}.json`)).default;
    expect(strings.foundOfRequired).toMatch(/\{\{found\}\}.*\{\{required\}\}/);
    expect(strings.foundOfRequiredWithErrors).toMatch(/\{\{found\}\}.*\{\{required\}\}.*\{\{errors\}\}/);
  });
});

describe('count grader', () => {
  it.each([
    [0, 1, 1, 'unsubmitted', ''],
    [1, 1, 1, 'correct', ''],
    [2, 1, 1, 'invalid', 'Select exactly 1. You have selected 2.'],
    [3, 5, undefined, 'invalid', 'Select at least 5. You have selected 3.'],
    [4, 1, 3, 'invalid', 'Select at most 3. You have selected 4.'],
    [9, undefined, undefined, 'correct', ''],
  ])('%s selected, min %s, max %s', (selected, min, max, correct, message) =>
    expect(gradeCount(selected, min, max)).toEqual({ correct, message }));
});
