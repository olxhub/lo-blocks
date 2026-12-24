// packages/shared/components/blocks/language-arts/TextSelection/ids.test.ts
import { describe, expect, it } from 'vitest';
import { idsOf, resolveIds } from './ids';
import { at, passageOf, PASSAGES } from './testPassages';
import type { Passage, TokenSpan } from './types';

function allTokenSpans({ tokens }: Passage): TokenSpan[] {
  return tokens.flatMap(({ textBlock }, first) => tokens.flatMap((token, last) =>
    (last >= first && token.textBlock === textBlock ? [{ first, last }] : [])));
}
const tokenIds = (body: string) => passageOf(body).tokens.map(({ id }) => id);

describe.each(PASSAGES)('every token span of: %s', (_, p) => {
  it('is what its IDs refer to', () => {
    for (const tokenSpan of allTokenSpans(p)) {
      expect(resolveIds(p, idsOf(p, tokenSpan))).toEqual(tokenSpan);
    }
  });

  it('has a stored form of its own', () => {
    const forms = allTokenSpans(p).map(tokenSpan => JSON.stringify(idsOf(p, tokenSpan)));
    expect(new Set(forms).size).toBe(forms.length);
  });
});

describe('generated token IDs', () => {
  it('count from the second occurrence, and keep case', () => {
    expect(tokenIds('I went home, then went out.')).toEqual(['#I', '#went', '#home', '#then', '#went.1', '#out']);
    expect(tokenIds('went Went went, went')).toEqual(['#went', '#Went', '#went.1', '#went.2']);
  });

  it('always count a text that itself ends like a count', () => {
    expect(tokenIds('3.5 v1.2 3.5 48,414 3')).toEqual(['#3.5.0', '#v1.2.0', '#3.5.1', '#48,414', '#3']);
    expect(tokenIds('3 3 3.1')).toEqual(['#3', '#3.1', '#3.1.0']);
  });

  it('count precomposed and decomposed spellings as one text', () => {
    expect(tokenIds('\u00e9 e\u0301')).toEqual(['#\u00e9', '#\u00e9.1']);
  });
});

describe('the IDs of a token span', () => {
  it('are those of its ends', () => {
    const p = passageOf('I went home, then went out.');
    expect(idsOf(p, { first: 1, last: 1 })).toEqual({ first: '#went', last: '#went' });
    expect(idsOf(p, { first: 2, last: 4 })).toEqual({ first: '#home', last: '#went.1' });
  });

  it('are the assigned ID only if it is exactly a key span that the author named', () => {
    const p = passageOf('The [big dog|dog] saw the dog.');
    expect(idsOf(p, { first: 1, last: 2 })).toEqual({ first: 'dog', last: 'dog' });
    expect(idsOf(p, { first: 0, last: 2 })).toEqual({ first: '#The', last: '#dog' });
    expect(idsOf(p, { first: 1, last: 3 })).toEqual({ first: '#big', last: '#saw' });
    expect(idsOf(p, { first: 2, last: 2 })).toEqual({ first: '#dog', last: '#dog' });
    expect(idsOf(p, { first: 2, last: 5 })).toEqual({ first: '#dog', last: '#dog.1' });
    expect(idsOf(passageOf('The [big dog] saw.'), { first: 1, last: 2 })).toEqual({ first: '#big', last: '#dog' });
  });
});

describe('resolving', () => {
  const p = passageOf('I went home, then went out 3.5 times.\n\nAnd [went back|verb] again.');

  it.each([
    '#went.0', '#went.01', '#went.3', '#went.x', '#Went', '#3.5', '#3.5.1', '#', '# ', '# I', '#I ', '#I home',
    'nope', '', 'went', '#verb', '##went', ' verb',
  ])('%j refers to nothing', id => expect(resolveIds(p, at(id))).toBeNull());

  it.each([['#home', '#I'], ['#went.1', '#went'], ['#home', '#And'], ['verb', '#And'], ['#I', 'verb'], ['#I', '#nope'], ['#nope', '#I']])(
    'from %j through %j is no span', (first, last) => expect(resolveIds(p, at(first, last))).toBeNull());

  it('accepts the tokens of a named key span', () => {
    expect(resolveIds(passageOf('The child [asks|verb].'), at('#asks'))).toEqual({ first: 2, last: 2 });
    expect(resolveIds(p, at('#went.2', '#back'))).toEqual(resolveIds(p, at('verb')));
  });

  it('accepts a mix: from the first token of the one, through the last of the other', () => {
    expect(resolveIds(p, at('#And', 'verb'))).toEqual({ first: 8, last: 10 });
    expect(resolveIds(p, at('verb', '#again'))).toEqual({ first: 9, last: 11 });
    expect(resolveIds(passageOf('I [went|verb] home, then went out.'), at('verb', '#home'))).toEqual({ first: 1, last: 2 });
  });
});
