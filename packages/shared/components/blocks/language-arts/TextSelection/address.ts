// packages/shared/components/blocks/language-arts/TextSelection/address.ts
//
// Addresses: how a stored answer names the text it selects. Only this module
// knows how they are spelled.
//
// An address names words, not character offsets or indices. So an answer
// still points at the same words after an author fixes a typo elsewhere in
// the passage, and a person can read one in an event log.
//
// For the passage "I went home, then went out.":
//
//   went         the first "went"
//   went.1       the second
//   went home    the token span from the first "went" through "home"
//   #verb        the key span the author named: [went|verb]
//
// Two token spans never share an address. An address whose words are no longer in
// the passage resolves to nothing; the nearest match is never guessed.
//
// TODO(later): tokens within a word, as "weed/e" and "weed.2/e.1". Text that
// a learner is still editing needs stable IDs for its words instead.

import { findToken } from './indices';
import type { Address, Passage, TokenSpan } from './types';

/**
 * A name for each token, given the texts of all tokens in passage order.
 * passage.ts calls this once and stores each name on its token.
 *
 * A token is named by its text. Later occurrences of the same text get a
 * count: "went", "went.1", "went.2". A text that itself ends in a dot and
 * digits always gets a count, even the first time ("3.5" is named "3.5.0"),
 * so that a name ending in ".digits" can only be read one way.
 */
export function namesOf(texts: string[]): string[] {
  const seen = new Map<string, number>();
  return texts.map(written => {
    // Composed and decomposed forms of one word are one name.
    const text = written.normalize('NFC');
    const occurrence = seen.get(text) ?? 0;
    seen.set(text, occurrence + 1);
    return occurrence > 0 || /\.[0-9]+$/.test(text) ? `${text}.${occurrence}` : text;
  });
}

/**
 * The address of a token span: "#id" if it is exactly a key span that the
 * author gave an ID, otherwise the name of its token, or of its first and last
 * tokens.
 */
export function addressOf(passage: Passage, tokenSpan: TokenSpan): Address {
  // The one place a string becomes an Address.
  return spell(passage, tokenSpan) as Address;
}

function spell(passage: Passage, { first, last }: TokenSpan): string {
  const named = passage.key.find(keySpan => keySpan.id && keySpan.first === first && keySpan.last === last);
  if (named) return `#${named.id}`;
  const { tokens } = passage;
  return first === last ? tokens[first].name : `${tokens[first].name} ${tokens[last].name}`;
}

/**
 * The token span an address names in this passage, or null.
 *
 * Takes any string, since a stored address was written for the passage as it
 * was at the time. It is strict: only a spelling that addressOf() writes
 * resolves. There is one exception. A key span with an ID also resolves by its
 * tokens ("went home" as well as "#verb"), so that an author can add an ID
 * to a key span without losing the answers already stored for it.
 */
export function resolveAddress(passage: Passage, address: string): TokenSpan | null {
  // Not ambiguous: "#" is punctuation, so no token's name begins with it.
  if (address.startsWith('#')) {
    const named = passage.key.find(keySpan => keySpan.id === address.slice(1));
    return named ? { first: named.first, last: named.last } : null;
  }
  const names = address.split(' ');
  if (names.length > 2) return null;
  const [first, last = first] = names.map(name =>
    findToken(passage.tokens, token => token.name === name));
  if (first === null || last === null) return null;
  if (names.length === 1) return { first, last };
  // A token span reads forwards, and stays inside one text block.
  if (last <= first) return null;
  return passage.tokens[first].textBlock === passage.tokens[last].textBlock ? { first, last } : null;
}
