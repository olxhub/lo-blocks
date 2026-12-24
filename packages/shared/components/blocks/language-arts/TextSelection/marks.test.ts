// packages/shared/components/blocks/language-arts/TextSelection/marks.test.ts
import { describe, expect, it } from 'vitest';
import {
  categoryOf, countSelected, decode, encode, isSelected, normalize, selectedRanges, setRange, type Marks,
} from './marks';
import { passageOf, PASSAGES, randomizer } from './testPassages';
import type { Passage } from './types';

const NONE: Marks = new Set();
const categoriesOf = (p: Passage) => (p.categories.length ? p.categories : ['']);

/** Any set of marks, several categories to a selectable span included, which only decoding can produce. */
function randomMarks(p: Passage, random: (n: number) => number): Marks {
  return new Set(p.selectables.flatMap((_, selectable) => categoriesOf(p).flatMap(category =>
    (random(2) ? [...setRange(p, NONE, selectable, selectable, category)] : []))));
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
    const spans = [...p.tokens.map(({ start, end }) => p.text.slice(start, end)), 'went.1', '#went', 'nowhere', 'a  b'];
    const records = Array.from({ length: 100 }, () => Array.from({ length: random(5) }, () => ({
      span: `${spans[random(spans.length)]}${random(2) ? ` ${spans[random(spans.length)]}` : ''}`,
      category: [undefined, 'claim', 'x', 'a', 7][random(5)],
    })));
    for (const stored of [...JUNK, ...records]) {
      const once = normalize(p, stored);
      expect(normalize(p, once)).toEqual(once);
      expect(countSelected(decode(p, stored))).toBeLessThanOrEqual(p.selectables.length);
    }
  });

  it('setRange sets exactly its selectable spans, in either direction', () => {
    if (!p.selectables.length) return;
    for (const marks of samples) {
      const [from, to] = [random(p.selectables.length), random(p.selectables.length)];
      const value = [null, ...categoriesOf(p)][random(categoriesOf(p).length + 1)];
      const next = setRange(p, marks, from, to, value);
      expect(setRange(p, marks, to, from, value)).toEqual(next);
      p.selectables.forEach((_selectable, i) => {
        const inside = Math.min(from, to) <= i && i <= Math.max(from, to);
        for (const category of categoriesOf(p)) {
          expect(isSelected(next, i, category)).toBe(inside ? category === value : isSelected(marks, i, category));
        }
      });
      expect(decode(p, encode(p, next))).toEqual(next);
    }
  });

  it('selecting and then clearing a selectable span leaves the others alone', () => {
    p.selectables.forEach((_selectable, a) => {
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
      expect(found.map(({ text }) => text)).toEqual(found.map(({ start, end }) => p.text.slice(start, end)));
      expect(found.map(r => r.start)).toEqual(found.map(r => r.start).sort((a, b) => a - b));
      for (const { from, to, start, end } of found) {
        expect(start < end).toBe(true);
        expect([p.selectables[from].start, p.selectables[to].end]).toEqual([start, end]);
      }
      const again = found.reduce<Marks>((all, { from, to, category }) =>
        new Set([...all, ...setRange(p, NONE, from, to, category)]), NONE);
      expect(again).toEqual(marks);
    }
  });
});

describe('normalize, one issue each', () => {
  const p = passageOf('The big dog, asleep.\nThe dog');
  const cut = passageOf('x a § [b c|bc] § d', 'between-cuts', ['claim', 'evidence']);
  const spans = (list: string[]) => list.map(span => ({ span }));

  it('junk shape: only records with a string span count', () => {
    const records = [{ span: 'big' }, { span: 1 }, null, 3, [], 'dog', { span: 'asleep', more: 1 }];
    expect(normalize(p, records)).toEqual(spans(['big', 'asleep']));
    expect(normalize(p, { span: 'big' })).toEqual([]);
    // Numbers are not records.
    expect(normalize(p, [0, 4, 5])).toEqual([]);
  });

  it('unknown category: the record is dropped; without categories, any is ignored', () => {
    const records = [
      { span: 'x a', category: 'claim' },
      { span: 'd', category: 'Claim' },
      { span: 'd' },
      { span: 'd', category: 1 },
    ];
    expect(normalize(cut, records)).toEqual([{ span: 'x a', category: 'claim' }]);
    expect(normalize(p, [{ span: 'big', category: 'claim' }, { span: 'dog', category: 1 }])).toEqual(spans(['big dog']));
  });

  it('unresolvable address: dropped, but an ID outlives a change of its words, or its own arrival', () => {
    expect(normalize(p, spans(['asleep', 'cat', 'dog The']))).toEqual(spans(['asleep']));
    expect(normalize(passageOf('The child [asks].'), spans(['asks']))).toEqual(spans(['asks']));
    expect(normalize(passageOf('The child [asks|verb].'), spans(['asks']))).toEqual(spans(['#verb']));
    expect(normalize(passageOf('a [d|stable] c'), spans(['#stable', 'a b']))).toEqual(spans(['#stable']));
  });

  it('partial selectable span: the record is ignored whole, so repair cannot improve a grade', () => {
    // "a c" begins inside "x a"; "x b" ends inside "b c".
    expect(normalize(cut, [{ span: 'a c', category: 'claim' }, { span: 'x b', category: 'claim' }])).toEqual([]);
    expect(normalize(cut, [{ span: 'x c', category: 'claim' }])).toHaveLength(2);
    // Inert text between bracketed selectable spans is not part of any.
    expect(normalize(passageOf('[a] b [c]', 'bracketed'), spans(['a c']))).toEqual(spans(['a', 'c']));
  });

  it('duplicates and overlaps: united', () => {
    expect(normalize(passageOf('a b c'), spans(['b c', 'a b', 'b', 'b']))).toEqual(spans(['a c']));
  });

  it('grouping: neighbouring tokens are one record, but not other selectable spans, lines or text blocks', () => {
    expect(normalize(p, spans(['The', 'big', 'dog', 'asleep', 'The.1', 'dog.1'])))
      .toEqual(spans(['The asleep', 'The.1 dog.1']));
    expect(normalize(passageOf('a b\nc d'), spans(['a d']))).toEqual(spans(['a b', 'c d']));
    expect(normalize(passageOf('one\n\ntwo'), spans(['one', 'two']))).toHaveLength(2);
    expect(normalize(passageOf('[one] [two]', 'bracketed'), spans(['one', 'two']))).toHaveLength(2);
    expect(normalize(passageOf('a b § c d', 'between-cuts'), spans(['a d']))).toEqual(spans(['a b', 'c d']));
  });

  it('ordering: by position, then by declared category, in canonical addresses', () => {
    expect(normalize(cut, [
      { span: 'd', category: 'claim' },
      { span: 'b c', category: 'evidence' },
      { span: '#bc', category: 'claim' },
    ])).toEqual([
      { span: '#bc', category: 'claim' },
      { span: '#bc', category: 'evidence' },
      { span: 'd', category: 'claim' },
    ]);
  });
});

describe('reading marks', () => {
  it('joins neighbours across punctuation but not across lines', () => {
    const p = passageOf('rain, hail. Snow\nfell again');
    expect(selectedRanges(p, setRange(p, NONE, 0, 3, '')).map(({ text }) => text)).toEqual(['rain, hail. Snow', 'fell']);
    expect(encode(p, setRange(p, NONE, 0, 3, ''))).toEqual([{ span: 'rain Snow' }, { span: 'fell' }]);
  });

  it('includes the punctuation of a stretch, in UTF-16 offsets', () => {
    const p = passageOf('🙂 “𝒳yz.” § ok', 'between-cuts', ['c']);
    expect(selectedRanges(p, setRange(p, NONE, 0, 0, 'c'))).toEqual(
      [{ from: 0, to: 0, start: 3, end: 10, text: '“𝒳yz.”', category: 'c' }]);
  });

  it('gives each selection as selectable spans, for the list of selections', () => {
    const p = passageOf('One two, three four', 'piece', ['claim', 'evidence']);
    const marks = setRange(p, setRange(p, NONE, 0, 1, 'evidence'), 3, 3, 'claim');
    expect(selectedRanges(p, marks)).toEqual([
      { from: 0, to: 1, start: 0, end: 7, text: 'One two', category: 'evidence' },
      { from: 3, to: 3, start: 15, end: 19, text: 'four', category: 'claim' },
    ]);
  });

  it('gives the category of a selectable span: "" without categories, null if not selected', () => {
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

  it('never leaves the passage: undeclared categories and missing selectable spans change nothing', () => {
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
