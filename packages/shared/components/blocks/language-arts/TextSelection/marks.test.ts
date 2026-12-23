// packages/shared/components/blocks/language-arts/TextSelection/marks.test.ts
import { describe, expect, it } from 'vitest';
import {
  categoryOf, checkCategories, countSelected, decode, encode, groupMarks, isSelected, normalize, readRecords,
  resolveRecords, selectedRanges, selectedTexts, setRange, toMarks, writeRecords, type Marks,
} from './marks';
import { passageOf, PASSAGES, randomizer } from './testPassages';
import type { Passage } from './types';

const NONE: Marks = new Set();
const categoriesOf = (p: Passage) => (p.categories.length ? p.categories : ['']);

/** Any set of marks, several categories to a choice included, which only decoding can produce. */
function randomMarks(p: Passage, random: (n: number) => number): Marks {
  return new Set(p.choices.flatMap((_, choice) => categoriesOf(p).flatMap(category =>
    (random(2) ? [...setRange(p, NONE, choice, choice, category)] : []))));
}

const JUNK = [
  undefined, null, 0, 3, NaN, '', 'went', true, {}, [], [[]], [0, 2, 5], [null], [undefined], ['went'], [['went']],
  { span: 'went' }, { length: 2, 0: { span: 'went' } }, [{}], [{ span: null }], [{ span: 1 }], [{ span: ['went'] }],
  [{ span: '' }], [{ span: '#' }], [{ span: 'went', category: {} }], [{ span: '__proto__' }], [{ span: 'constructor toString' }],
  [{ span: { span: { span: [] } } }, [[{ span: 'went' }]], 4, { span: 'went', category: 'claim', extra: [1] }],
];

describe.each(PASSAGES)('with the passage: %s', (_, p) => {
  const random = randomizer(7);
  const samples = Array.from({ length: 60 }, () => randomMarks(p, random));

  it('decode(encode(m)) = m, whatever the order of storage', () => {
    for (const marks of samples) {
      expect(decode(p, encode(p, marks))).toEqual(marks);
      expect(decode(p, encode(p, marks).reverse())).toEqual(marks);
    }
  });

  it('normalize leaves a canonical value as it is, also after JSON', () => {
    for (const marks of samples) {
      const stored = encode(p, marks);
      expect(normalize(p, stored)).toEqual(stored);
      expect(normalize(p, JSON.parse(JSON.stringify(stored)))).toEqual(stored);
    }
  });

  it('normalize is total, and idempotent, on junk', () => {
    const spans = [...p.pieces.map(({ start, end }) => p.text.slice(start, end)), 'went.1', '#went', 'nowhere', 'a  b'];
    const records = Array.from({ length: 100 }, () => Array.from({ length: random(5) }, () => ({
      span: `${spans[random(spans.length)]}${random(2) ? ` ${spans[random(spans.length)]}` : ''}`,
      category: [undefined, 'claim', 'x', 'a', 7][random(5)],
    })));
    for (const stored of [...JUNK, ...records]) {
      const once = normalize(p, stored);
      expect(normalize(p, once)).toEqual(once);
      expect(countSelected(decode(p, stored))).toBeLessThanOrEqual(p.choices.length);
    }
  });

  it('setRange sets exactly its choices, in either direction', () => {
    if (!p.choices.length) return;
    for (const marks of samples) {
      const [from, to] = [random(p.choices.length), random(p.choices.length)];
      const value = [null, ...categoriesOf(p)][random(categoriesOf(p).length + 1)];
      const next = setRange(p, marks, from, to, value);
      expect(setRange(p, marks, to, from, value)).toEqual(next);
      p.choices.forEach((_choice, i) => {
        const inside = Math.min(from, to) <= i && i <= Math.max(from, to);
        for (const category of categoriesOf(p)) {
          expect(isSelected(next, i, category)).toBe(inside ? category === value : isSelected(marks, i, category));
        }
      });
      expect(decode(p, encode(p, next))).toEqual(next);
    }
  });

  it('selecting and then clearing a choice leaves the others alone', () => {
    p.choices.forEach((_choice, a) => {
      const marks = samples[a % samples.length];
      const cleared = setRange(p, setRange(p, marks, a, a, categoriesOf(p)[0]), a, a, null);
      expect(cleared).toEqual(setRange(p, marks, a, a, null));
      expect(isSelected(cleared, a)).toBe(false);
    });
  });

  it('ranges and texts have one entry per record, and stay in the text', () => {
    for (const marks of samples) {
      const found = selectedRanges(p, marks);
      expect(found).toHaveLength(encode(p, marks).length);
      expect(selectedTexts(p, marks)).toEqual(found.map(({ start, end }) => p.text.slice(start, end)));
      expect(found.map(r => r.start)).toEqual(found.map(r => r.start).sort((a, b) => a - b));
      for (const { from, to, start, end } of found) {
        expect(start < end).toBe(true);
        expect([p.choices[from].start, p.choices[to].end]).toEqual([start, end]);
      }
      const again = found.reduce<Marks>((all, { from, to, category }) =>
        new Set([...all, ...setRange(p, NONE, from, to, category)]), NONE);
      expect(again).toEqual(marks);
    }
  });
});

describe('the stages of normalize', () => {
  const p = passageOf('The big dog, asleep.\nThe dog');
  const cut = passageOf('x a § [b c|bc] § d', 'between-cuts', ['claim', 'evidence']);

  it('1. readRecords keeps records with a string span', () => {
    expect(readRecords([{ span: 'a' }, { span: 1 }, null, 3, [], 'a', { span: 'b', category: 2, more: 1 }]))
      .toEqual([{ span: 'a' }, { span: 'b', category: 2, more: 1 }]);
    expect(readRecords({ span: 'a' })).toEqual([]);
    expect(readRecords([0, 4, 5])).toEqual([]);
  });

  it('2. checkCategories drops undeclared categories, or ignores them all', () => {
    const records = [{ span: 'a', category: 'claim' }, { span: 'b', category: 'Claim' }, { span: 'c' }, { span: 'd', category: 1 }];
    expect(checkCategories(cut, records)).toEqual([{ span: 'a', category: 'claim' }]);
    expect(checkCategories(p, records)).toEqual(['a', 'b', 'c', 'd'].map(span => ({ span, category: '' })));
  });

  it('3. resolveRecords drops what is not in the passage', () => {
    expect(resolveRecords(p, ['dog', 'cat', 'The dog', 'dog The'].map(span => ({ span, category: '' }))))
      .toEqual([{ run: { first: 2, last: 2 }, category: '' }, { run: { first: 0, last: 2 }, category: '' }]);
  });

  it('4. toMarks takes whole choices only, and collapses overlaps', () => {
    const marks = (first: number, last: number) => toMarks(cut, [{ run: { first, last }, category: 'claim' }]);
    expect(countSelected(marks(0, 1))).toBe(1);
    expect(countSelected(marks(0, 3))).toBe(2);
    expect(marks(1, 3)).toEqual(NONE); // begins inside "x a"
    expect(marks(2, 2)).toEqual(NONE); // ends inside "b c"
    const overlapping = [{ run: { first: 0, last: 1 }, category: '' }, { run: { first: 1, last: 2 }, category: '' }];
    expect(toMarks(p, [...overlapping, ...overlapping])).toEqual(setRange(p, NONE, 0, 2, ''));
  });

  it('5. groupMarks merges neighbouring pieces, but not other choices, lines or blocks', () => {
    const all = (q: Passage) => groupMarks(q, setRange(q, NONE, 0, q.choices.length - 1, '')).map(g => g.run);
    expect(all(p)).toEqual([{ first: 0, last: 3 }, { first: 4, last: 5 }]);
    expect(all(passageOf('one\n\ntwo'))).toHaveLength(2);
    expect(all(passageOf('[one] [two]', 'bracketed'))).toHaveLength(2);
    expect(all(passageOf('one § two', 'between-cuts'))).toHaveLength(2);
  });

  it('6. writeRecords sorts by position, then category, and writes canonical addresses', () => {
    const run = { first: 2, last: 3 };
    expect(writeRecords(cut, [
      { run: { first: 4, last: 4 }, category: 'claim' }, { run, category: 'evidence' }, { run, category: 'claim' },
    ])).toEqual([{ span: '#bc', category: 'claim' }, { span: '#bc', category: 'evidence' }, { span: 'd', category: 'claim' }]);
    expect(writeRecords(p, [{ run: { first: 0, last: 2 }, category: '' }])).toEqual([{ span: 'The dog' }]);
  });
});

describe('normalize: edge cases', () => {
  it('unites overlapping records', () => {
    expect(normalize(passageOf('a b c'), [{ span: 'b c' }, { span: 'a b' }, { span: 'b' }])).toEqual([{ span: 'a c' }]);
  });

  it('splits a record that spans two whole stretches, or two lines', () => {
    expect(normalize(passageOf('a b § c d', 'between-cuts'), [{ span: 'a d' }])).toEqual([{ span: 'a b' }, { span: 'c d' }]);
    expect(normalize(passageOf('a b\nc d'), [{ span: 'a d' }])).toEqual([{ span: 'a b' }, { span: 'c d' }]);
  });

  it('ignores whole a record that covers part of a choice, so repair cannot improve a grade', () => {
    expect(normalize(passageOf('x a § [b c]', 'between-cuts'), [{ span: 'a c' }])).toEqual([]);
  });

  it('keeps an answer when the author adds an ID, and then writes the ID', () => {
    expect(normalize(passageOf('The child [asks].'), [{ span: 'asks' }])).toEqual([{ span: 'asks' }]);
    expect(normalize(passageOf('The child [asks|verb].'), [{ span: 'asks' }])).toEqual([{ span: '#verb' }]);
  });

  it('keeps a named answer when its words change, but not one that extends it', () => {
    const after = passageOf('a [d|stable] c');
    expect(normalize(after, [{ span: '#stable' }])).toEqual([{ span: '#stable' }]);
    expect(normalize(after, [{ span: 'a b' }])).toEqual([]);
  });

  it('reads answers from other content, or from the old block, as nothing selected', () => {
    expect(normalize(passageOf('I want a new ball'), [{ span: 'went' }])).toEqual([]);
    expect(normalize(passageOf('I want a new ball'), [0, 1])).toEqual([]);
  });

  it('takes only bracketed text from a record that runs across inert text', () => {
    expect(normalize(passageOf('[a] b [c]', 'bracketed'), [{ span: 'a c' }])).toEqual([{ span: 'a' }, { span: 'c' }]);
  });
});

describe('reading marks', () => {
  it('joins neighbours across punctuation but not across lines', () => {
    const p = passageOf('rain, hail. Snow\nfell again');
    expect(selectedTexts(p, setRange(p, NONE, 0, 3, ''))).toEqual(['rain, hail. Snow', 'fell']);
    expect(encode(p, setRange(p, NONE, 0, 3, ''))).toEqual([{ span: 'rain Snow' }, { span: 'fell' }]);
  });

  it('includes the punctuation of a stretch, in UTF-16 offsets', () => {
    const p = passageOf('🙂 “𝒳yz.” § ok', 'between-cuts', ['c']);
    expect(selectedRanges(p, setRange(p, NONE, 0, 0, 'c'))).toEqual(
      [{ from: 0, to: 0, start: 3, end: 10, text: '“𝒳yz.”', category: 'c' }]);
  });

  it('gives each selection as choices, for the list of selections', () => {
    const p = passageOf('One two, three four', 'piece', ['claim', 'evidence']);
    const marks = setRange(p, setRange(p, NONE, 0, 1, 'evidence'), 3, 3, 'claim');
    expect(selectedRanges(p, marks)).toEqual([
      { from: 0, to: 1, start: 0, end: 7, text: 'One two', category: 'evidence' },
      { from: 3, to: 3, start: 15, end: 19, text: 'four', category: 'claim' },
    ]);
  });

  it('gives the category of a choice: "" without categories, null if not selected', () => {
    const p = passageOf('a b', 'piece', ['claim', 'evidence']);
    const both = decode(p, [{ span: 'a', category: 'evidence' }, { span: 'a', category: 'claim' }]);
    expect(categoryOf(p, both, 0)).toBe('claim');
    expect(categoryOf(p, both, 1)).toBeNull();
    expect(countSelected(both)).toBe(1);
    const q = passageOf('a b');
    expect(categoryOf(q, setRange(q, NONE, 0, 0, ''), 0)).toBe('');
  });
});

describe('setRange', () => {
  it('replaces other categories', () => {
    const p = passageOf('a b c', 'piece', ['claim', 'evidence']);
    const marks = setRange(p, setRange(p, NONE, 1, 1, 'evidence'), 2, 0, 'claim');
    expect(encode(p, marks)).toEqual([{ span: 'a c', category: 'claim' }]);
  });

  it('never leaves the passage: undeclared categories and missing choices change nothing', () => {
    const p = passageOf('a b', 'piece', ['claim']);
    expect(setRange(p, NONE, 0, 0, 'other')).toEqual(NONE);
    expect(setRange(p, NONE, 0, 0, '')).toEqual(NONE);
    expect(countSelected(setRange(p, NONE, -3, 9, 'claim'))).toBe(2);
    expect(setRange(p, NONE, 2, 9, 'claim')).toEqual(NONE);
    expect(setRange(p, NONE, -3, -1, 'claim')).toEqual(NONE);
  });

  it('takes ends of any size, and ignores those that are not integers', () => {
    const p = passageOf('a');
    const all = setRange(p, NONE, 0, 0, '');
    expect(setRange(p, NONE, 0, 4294967296, '')).toEqual(all);
    for (const end of [Infinity, -Infinity, NaN, 0.5]) {
      expect(setRange(p, all, 0, end, null)).toEqual(all);
      expect(setRange(p, all, end, 0, null)).toEqual(all);
    }
  });
});
