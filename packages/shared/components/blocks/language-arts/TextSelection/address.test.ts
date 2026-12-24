// packages/shared/components/blocks/language-arts/TextSelection/address.test.ts
import { describe, expect, it } from 'vitest';
import { addressOf, resolveAddress } from './address';
import { passageOf, PASSAGES } from './testPassages';
import type { Passage, TokenSpan } from './types';

function allTokenSpans({ tokens }: Passage): TokenSpan[] {
  return tokens.flatMap(({ textBlock }, first) => tokens.flatMap((token, last) =>
    (last >= first && token.textBlock === textBlock ? [{ first, last }] : [])));
}
const singles = (p: Passage) => p.tokens.map((_, i) => addressOf(p, { first: i, last: i }));

describe.each(PASSAGES)('every token span of: %s', (_, p) => {
  it('resolves from its address', () => {
    for (const tokenSpan of allTokenSpans(p)) {
      expect(resolveAddress(p, addressOf(p, tokenSpan))).toEqual(tokenSpan);
    }
  });

  it('has an address of its own', () => {
    const addresses = allTokenSpans(p).map(tokenSpan => addressOf(p, tokenSpan));
    expect(new Set(addresses).size).toBe(addresses.length);
  });
});

describe('spelling', () => {
  it('counts from the second occurrence, and keeps case', () => {
    expect(singles(passageOf('went Went went, went'))).toEqual(['went', 'Went', 'went.1', 'went.2']);
  });

  it('always counts a text that itself ends like a count', () => {
    expect(singles(passageOf('3.5 v1.2 3.5 48,414 3'))).toEqual(['3.5.0', 'v1.2.0', '3.5.1', '48,414', '3']);
  });

  it('counts precomposed and decomposed spellings as one text', () => {
    expect(singles(passageOf('\u00e9 e\u0301'))).toEqual(['\u00e9', '\u00e9.1']);
  });

  it('names a token span by its ends, or by the ID of exactly that key span', () => {
    const p = passageOf('The [big dog|dog] saw the dog.');
    expect(addressOf(p, { first: 1, last: 2 })).toBe('#dog');
    expect(addressOf(p, { first: 0, last: 2 })).toBe('The dog');
    expect(addressOf(p, { first: 2, last: 2 })).toBe('dog');
    expect(addressOf(p, { first: 2, last: 5 })).toBe('dog dog.1');
  });
});

describe('strict resolution', () => {
  const p = passageOf('I went home, then went out 3.5 times.\n\nAnd [went|verb] back.');

  it.each([
    'went.0', 'went.01', 'went.3', 'went.x', 'Went', '3.5', '3.5.1', '', ' ', 'I  home', ' I', 'I ', 'I home out', 'I\thome',
    'home I', 'went went', 'home And', '#nope', '#', '#verb out', 'verb', '#went',
  ])('%j does not resolve', address => expect(resolveAddress(p, address)).toBeNull());

  it('accepts the address by tokens of a key span that has an ID', () => {
    expect(resolveAddress(passageOf('The child [asks|verb].'), 'asks')).toEqual({ first: 2, last: 2 });
    expect(resolveAddress(p, 'went.2')).toEqual(resolveAddress(p, '#verb'));
  });
});
