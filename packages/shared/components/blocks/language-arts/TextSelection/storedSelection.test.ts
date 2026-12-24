// packages/shared/components/blocks/language-arts/TextSelection/storedSelection.test.ts
import { describe, expect, it } from 'vitest';
import { decode, selectedRanges } from './marks';
import { fingerprintOf, migrate, MIGRATION_RULES, readStored, toStored } from './storedSelection';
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
