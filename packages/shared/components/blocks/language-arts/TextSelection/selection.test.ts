// packages/shared/components/blocks/language-arts/TextSelection/selection.test.ts
import { describe, expect, it } from 'vitest';
import {
  categoryOf, countSelected, decode, encode, fingerprintOf, isSelected, migrate, MIGRATION_RULES,
  normalize, readStored, selectedRanges, setRange, toStored, type LearnerSelection,
} from './selection';
import { at, passageOf, PASSAGES, randomizer } from './testPassages';
import type { Passage } from './model';

const NONE: LearnerSelection = new Set();
const categoriesOf = (p: Passage) => (p.categories.length ? p.categories : ['']);

/** Any LearnerSelection, several Categories to a SelectableSpan included, which only decoding can produce. */
function randomSelection(p: Passage, random: (n: number) => number): LearnerSelection {
  return new Set(p.selectableSpans.flatMap((_, selectable) => categoriesOf(p).flatMap(category =>
    (random(2) ? [...setRange(p, NONE, selectable, selectable, category)] : []))));
}

const JUNK = [
  undefined, null, 0, 3, NaN, '', 'went', true, {}, [], [[]], [0, 2, 5], [null], [undefined], ['went'], [['went']],
  at('#went'), { length: 2, 0: at('#went') }, [{}], [{ first: '#went' }], [{ last: '#went' }], [{ first: 1, last: 1 }],
  [{ first: null, last: '#went' }], [{ first: ['went'], last: ['went'] }], [at('#')], [at('')], [at('#__proto__')],
  [at('#constructor', '#toString')], [{ ...at('#went'), category: {} }],
  [{ first: { first: [] }, last: {} }, [[at('#went')]], 4, { ...at('#went'), category: 'claim', extra: [1] }],
  // The format before this one, and one with a separate form for a named KeySpan.
  [{ span: 'went' }], [{ span: '#went' }], [{ id: 'went' }],
];

describe.each(PASSAGES)('with the passage: %s', (_, p) => {
  const random = randomizer(7);
  const samples = Array.from({ length: 60 }, () => randomSelection(p, random));

  it('decode(encode(m)) = m, whatever the order of storage', () => {
    for (const selection of samples) {
      expect(decode(p, encode(p, selection))).toEqual(selection);
      expect(decode(p, encode(p, selection).reverse())).toEqual(selection);
    }
  });

  it('normalize leaves a canonical value as it is, also after JSON', () => {
    for (const selection of samples) {
      const stored = encode(p, selection);
      expect(normalize(p, stored)).toEqual(stored);
      expect(normalize(p, JSON.parse(JSON.stringify(stored)))).toEqual(stored);
    }
  });

  it('normalize is total, and idempotent, on junk', () => {
    const ids = [...p.tokens.map(token => token.id), 'went.1', '#went', 'nowhere', 'a b'];
    const lists = Array.from({ length: 100 }, () => Array.from({ length: random(5) }, () => ({
      ...at(ids[random(ids.length)], random(2) ? ids[random(ids.length)] : undefined),
      category: [undefined, 'claim', 'x', 'a', 7][random(5)],
    })));
    for (const stored of [...JUNK, ...lists]) {
      const once = normalize(p, stored);
      expect(normalize(p, once)).toEqual(once);
      expect(countSelected(decode(p, stored))).toBeLessThanOrEqual(p.selectableSpans.length);
    }
  });

  it('setRange sets exactly its selectable spans, in either direction', () => {
    if (!p.selectableSpans.length) return;
    for (const selection of samples) {
      const [from, to] = [random(p.selectableSpans.length), random(p.selectableSpans.length)];
      const value = [null, ...categoriesOf(p)][random(categoriesOf(p).length + 1)];
      const next = setRange(p, selection, from, to, value);
      expect(setRange(p, selection, to, from, value)).toEqual(next);
      p.selectableSpans.forEach((_selectable, i) => {
        const inside = Math.min(from, to) <= i && i <= Math.max(from, to);
        for (const category of categoriesOf(p)) {
          expect(isSelected(next, i, category)).toBe(inside ? category === value : isSelected(selection, i, category));
        }
      });
      expect(decode(p, encode(p, next))).toEqual(next);
    }
  });

  it('selecting and then clearing a selectable span leaves the others alone', () => {
    p.selectableSpans.forEach((_selectable, a) => {
      const selection = samples[a % samples.length];
      const cleared = setRange(p, setRange(p, selection, a, a, categoriesOf(p)[0]), a, a, null);
      expect(cleared).toEqual(setRange(p, selection, a, a, null));
      expect(isSelected(cleared, a)).toBe(false);
    });
  });

  it('ranges and texts have one entry per stored span, and stay in the text', () => {
    for (const selection of samples) {
      const found = selectedRanges(p, selection);
      expect(found).toHaveLength(encode(p, selection).length);
      expect(found.map(({ text }) => text)).toEqual(found.map(({ start, end }) => p.displayText.slice(start, end)));
      expect(found.map(r => r.start)).toEqual(found.map(r => r.start).sort((a, b) => a - b));
      for (const { from, to, start, end } of found) {
        expect(start < end).toBe(true);
        expect([p.selectableSpans[from].start, p.selectableSpans[to].end]).toEqual([start, end]);
      }
      const again = found.reduce<LearnerSelection>((all, { from, to, category }) =>
        new Set([...all, ...setRange(p, NONE, from, to, category)]), NONE);
      expect(again).toEqual(selection);
    }
  });
});

describe('normalize, one issue each', () => {
  const p = passageOf('The big dog, asleep.\nThe dog');
  const cut = passageOf('x a § [b c|bc] § d', 'between-cuts', ['claim', 'evidence']);

  it('junk shape: only entries with two string IDs count', () => {
    const entries = [
      at('#big'), { first: '#The' }, { first: 1, last: '#dog' }, null, 3, [], 'dog', { ...at('#asleep'), more: 1 }];
    expect(normalize(p, entries)).toEqual([at('#big'), at('#asleep')]);
    expect(normalize(p, at('#big'))).toEqual([]);
    expect(normalize(p, [0, 4, 5])).toEqual([]);
    expect(normalize(p, [{ span: 'big' }])).toEqual([]);
  });

  it('unknown category: the span is dropped; without categories, any is ignored', () => {
    const stored = [
      { first: '#x', last: '#a', category: 'claim' },
      { first: '#d', last: '#d', category: 'Claim' },
      at('#d'),
      { first: '#d', last: '#d', category: 1 },
    ];
    expect(normalize(cut, stored)).toEqual([{ first: '#x', last: '#a', category: 'claim' }]);
    expect(normalize(p, [{ first: '#big', last: '#big', category: 'claim' }, { first: '#dog', last: '#dog', category: 'x' }])).toEqual([at('#big', '#dog')]);
  });

  it('unknown ID: dropped, but an assigned ID outlives a change of its words, or its own arrival', () => {
    expect(normalize(p, [at('#asleep'), at('#cat'), at('#dog', '#The')])).toEqual([at('#asleep')]);
    expect(normalize(passageOf('The child [asks].'), [at('#asks')])).toEqual([at('#asks')]);
    expect(normalize(passageOf('The child [asks|verb].'), [at('#asks')])).toEqual([at('verb')]);
    expect(normalize(passageOf('a [d|stable] c'), [at('stable'), at('#a', '#b')])).toEqual([at('stable')]);
  });

  it('partial selectable span: it is ignored whole, so repair cannot improve a grade', () => {
    // "a c" begins inside "x a"; "x b" ends inside "b c".
    expect(normalize(cut, [{ first: '#a', last: '#c', category: 'claim' }, { first: '#x', last: '#b', category: 'claim' }])).toEqual([]);
    expect(normalize(cut, [{ first: '#x', last: '#c', category: 'claim' }])).toHaveLength(2);
    // Inert text between bracketed SelectableSpans is not part of any.
    expect(normalize(passageOf('[a] b [c]', 'bracketed'), [at('#a', '#c')])).toEqual([at('#a'), at('#c')]);
  });

  it('duplicates and overlaps: united', () => {
    expect(normalize(passageOf('a b c'), [at('#b', '#c'), at('#a', '#b'), at('#b'), at('#b')])).toEqual([at('#a', '#c')]);
  });

  it('grouping: neighbouring tokens are one span, but not other selectable spans, lines or text blocks', () => {
    expect(normalize(p, [at('#The'), at('#big'), at('#dog'), at('#asleep'), at('#The.1'), at('#dog.1')]))
      .toEqual([at('#The', '#asleep'), at('#The.1', '#dog.1')]);
    expect(normalize(passageOf('a b\nc d'), [at('#a', '#d')])).toEqual([at('#a', '#b'), at('#c', '#d')]);
    expect(normalize(passageOf('one\n\ntwo'), [at('#one'), at('#two')])).toHaveLength(2);
    expect(normalize(passageOf('[one] [two]', 'bracketed'), [at('#one'), at('#two')])).toHaveLength(2);
    expect(normalize(passageOf('a b § c d', 'between-cuts'), [at('#a', '#d')])).toEqual([at('#a', '#b'), at('#c', '#d')]);
  });

  it('ordering: by position, then by declared category, by canonical IDs', () => {
    expect(normalize(cut, [
      { first: '#d', last: '#d', category: 'claim' },
      { first: '#b', last: '#c', category: 'evidence' },
      { first: 'bc', last: 'bc', category: 'claim' },
    ])).toEqual([
      { first: 'bc', last: 'bc', category: 'claim' },
      { first: 'bc', last: 'bc', category: 'evidence' },
      { first: '#d', last: '#d', category: 'claim' },
    ]);
  });
});

describe('reading a LearnerSelection', () => {
  it('joins neighbours across punctuation but not across lines', () => {
    const p = passageOf('rain, hail. Snow\nfell again');
    expect(selectedRanges(p, setRange(p, NONE, 0, 3, '')).map(({ text }) => text)).toEqual(['rain, hail. Snow', 'fell']);
    expect(encode(p, setRange(p, NONE, 0, 3, ''))).toEqual([at('#rain', '#Snow'), at('#fell')]);
  });

  it('includes the punctuation of a stretch, in UTF-16 offsets', () => {
    const p = passageOf('🙂 “𝒳yz.” § ok', 'between-cuts', ['c']);
    expect(selectedRanges(p, setRange(p, NONE, 0, 0, 'c'))).toEqual(
      [{ from: 0, to: 0, start: 3, end: 10, text: '“𝒳yz.”', category: 'c' }]);
  });

  it('gives each selection as selectable spans, for the list of selections', () => {
    const p = passageOf('One two, three four', 'piece', ['claim', 'evidence']);
    const selection = setRange(p, setRange(p, NONE, 0, 1, 'evidence'), 3, 3, 'claim');
    expect(selectedRanges(p, selection)).toEqual([
      { from: 0, to: 1, start: 0, end: 7, text: 'One two', category: 'evidence' },
      { from: 3, to: 3, start: 15, end: 19, text: 'four', category: 'claim' },
    ]);
  });

  it('gives the category of a selectable span: "" without categories, null if not selected', () => {
    const p = passageOf('a b', 'piece', ['claim', 'evidence']);
    const both = decode(p, [{ first: '#a', last: '#a', category: 'evidence' }, { first: '#a', last: '#a', category: 'claim' }]);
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
    const selection = setRange(p, setRange(p, NONE, 1, 1, 'evidence'), 2, 0, 'claim');
    expect(encode(p, selection)).toEqual([{ first: '#a', last: '#c', category: 'claim' }]);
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

// --- The StoredSelection ---

const TEXT = 'Learners forget new words quickly.';
const passage = passageOf(TEXT);
const stored = toStored(passage, readStored(passage, { spans: [at('#Learners')], fingerprint: fingerprintOf(passage) }));

describe('a stored answer', () => {
  it('holds the spans and the fingerprint of the text', () => {
    expect(stored).toEqual({ spans: [{ first: '#Learners', last: '#Learners' }], fingerprint: '79c605b3' });
  });

  it('is read back on the same text, normalized', () => {
    expect(readStored(passage, stored)).toEqual([at('#Learners')]);
    expect(readStored(passage, { ...stored, spans: [at('#quickly'), at('#words'), at('#gone')] }))
      .toEqual([at('#words', '#quickly')]);
  });

  it('keeps a span on a changed text while its IDs are there, and is itself unchanged', () => {
    const before = JSON.stringify(stored);
    expect(readStored(passageOf('Learners forget new words very quickly.'), stored)).toEqual([at('#Learners')]);
    expect(readStored(passageOf('Students forget new words quickly.'), stored)).toEqual([]);
    expect(migrate(passageOf('Students forget.'), stored)).toEqual(stored.spans);
    expect(JSON.stringify(stored)).toBe(before);
  });

  it('known fault: follows a generated ID to an earlier copy of the word, and grows with words put inside', () => {
    const copied = passageOf(`Learners really forget. ${TEXT}`);
    const [moved] = selectedRanges(copied, decode(copied, readStored(copied, stored)));
    expect(moved).toMatchObject({ start: 0, text: 'Learners' });
    const phrase = { ...stored, spans: [at('#words', '#quickly')] };
    const wider = passageOf('Learners forget new words very quickly.');
    expect(selectedRanges(wider, decode(wider, readStored(wider, phrase))).map(({ text }) => text))
      .toEqual(['words very quickly']);
  });

  it('has a second rule, not in use: only on exactly the text it was made on', () => {
    const { exactTextOnly } = MIGRATION_RULES;
    expect(exactTextOnly(passage, stored)).toEqual(stored.spans);
    expect(exactTextOnly(passageOf('Learners forget new words very quickly.'), stored)).toEqual([]);
    expect(exactTextOnly(passageOf('[Learners|who] forget new words quickly.'), stored)).toEqual(stored.spans);
    expect(migrate).toBe(MIGRATION_RULES.keepWhileIdsExist);
  });

  it('keeps a span with an assigned ID when its words are rewritten', () => {
    const named = passageOf('[Learners|who] forget new words quickly.');
    const answer = toStored(named, readStored(named, { ...stored, spans: [at('who')] }));
    const reworded = passageOf('[Most students|who] forget new words quickly.');
    expect(selectedRanges(reworded, decode(reworded, readStored(reworded, answer))).map(({ text }) => text))
      .toEqual(['Most students']);
  });

  it('survives a change to the brackets, which is no change to the text', () => {
    expect(readStored(passageOf('[Learners|who] forget new words quickly.'), stored)).toEqual([at('who')]);
  });

  it.each([
    undefined, null, 0, '', 'Learners', [], {}, [{ span: 'Learners' }], [at('#Learners')], { spans: [at('#Learners')] },
    { ...stored, fingerprint: null }, { ...stored, spans: null }, { ...stored, spans: [{ span: 'Learners' }] },
  ])('of another shape is empty: %j', value => expect(readStored(passage, value)).toEqual([]));
});
