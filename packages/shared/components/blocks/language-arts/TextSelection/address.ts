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
//   went home    the run from the first "went" through "home"
//   #verb        the run the author named: [went|verb]
//
// Two runs never share an address. An address whose words are no longer in
// the passage resolves to nothing; the nearest match is never guessed.
//
// TODO(later): pieces within a word, as "weed/e" and "weed.2/e.1". Text that
// a learner is still editing needs stable IDs for its words instead.

import { findPiece } from './indices';
import type { Address, Passage, Run } from './types';

/**
 * A name for each piece, given the texts of all pieces in passage order.
 * passage.ts calls this once and stores each name on its piece.
 *
 * A piece is named by its text. Later occurrences of the same text get a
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
 * The address of a run: "#id" if it is exactly a key run that the author gave
 * an ID, otherwise the name of its piece, or of its first and last pieces.
 */
export function addressOf(passage: Passage, run: Run): Address {
  // The one place a string becomes an Address.
  return spell(passage, run) as Address;
}

function spell(passage: Passage, { first, last }: Run): string {
  const named = passage.key.find(run => run.id && run.first === first && run.last === last);
  if (named) return `#${named.id}`;
  const { pieces } = passage;
  return first === last ? pieces[first].name : `${pieces[first].name} ${pieces[last].name}`;
}

/**
 * The run an address names in this passage, or null.
 *
 * Takes any string, since a stored address was written for the passage as it
 * was at the time. It is strict: only a spelling that addressOf() writes
 * resolves. There is one exception. A run with an ID also resolves by its
 * pieces ("went home" as well as "#verb"), so that an author can add an ID
 * to a run without losing the answers already stored for it.
 */
export function resolveAddress(passage: Passage, address: string): Run | null {
  // Not ambiguous: "#" is punctuation, so no piece's name begins with it.
  if (address.startsWith('#')) {
    const named = passage.key.find(run => run.id === address.slice(1));
    return named ? { first: named.first, last: named.last } : null;
  }
  const names = address.split(' ');
  if (names.length > 2) return null;
  const [first, last = first] = names.map(name =>
    findPiece(passage.pieces, piece => piece.name === name));
  if (first === null || last === null) return null;
  if (names.length === 1) return { first, last };
  // A run reads forwards, and stays inside one block.
  if (last <= first) return null;
  return passage.pieces[first].block === passage.pieces[last].block ? { first, last } : null;
}
