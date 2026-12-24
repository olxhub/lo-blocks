// packages/shared/components/blocks/language-arts/TextSelection/storedSelection.test.ts
import { describe, expect, it } from 'vitest';
import { fingerprintOf, migrate, readStored, toStored } from './storedSelection';
import { at, passageOf } from './testPassages';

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

  it('is not moved to an earlier copy of the word that the author inserts', () => {
    const edited = passageOf(`Learners really forget new words quickly. ${TEXT}`);
    const before = JSON.stringify(stored);
    expect(readStored(edited, stored)).toEqual([]);
    expect(migrate(edited, stored)).toEqual([]);
    expect(JSON.stringify(stored)).toBe(before);
  });

  it('survives a change to the brackets, which is no change to the text', () => {
    expect(readStored(passageOf('[Learners|who] forget new words quickly.'), stored)).toEqual([at('who')]);
  });

  it.each([
    undefined, null, 0, '', 'Learners', [], {}, [{ span: 'Learners' }], [at('#Learners')], { spans: [at('#Learners')] },
    { ...stored, fingerprint: null }, { ...stored, spans: null }, { ...stored, spans: [{ span: 'Learners' }] },
  ])('of another shape is empty: %j', value => expect(readStored(passage, value)).toEqual([]));
});
