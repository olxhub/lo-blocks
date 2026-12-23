// packages/shared/components/blocks/language-arts/TextSelection/address.ts
//
// Addresses: the canonical name of a run, as stored in a selection. Only this
// module knows how they are spelled.
//
//   I went home, then went out.
//
//   went         the first "went"
//   went.1       the second
//   went home    from the first "went" through "home"
//   #verb        the run the author named: [went|verb]
//
// Two runs never share an address, and one whose words are gone does not
// resolve; it is never guessed.
//
// TODO(later): pieces within a word, as "weed/e" and "weed.2/e.1". Text that
// a learner is still editing needs stable IDs for its words instead.

import { findPiece } from './indices';
import type { Address, Passage, Run } from './types';

/**
 * The names of the pieces with these texts, in order: passage.ts stores each
 * on its piece. A piece is named by its text, and from its second occurrence
 * also by that: "went", "went.1". A text that itself ends in ".digits" always
 * gets one ("3.5.0"), so that a final ".digits" is always an occurrence.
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
 * "#id" if the run is exactly a key run with an ID, otherwise the names of its
 * first and last pieces.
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
 * Strict: only what addressOf writes resolves. The one alias is the address by
 * pieces of a run that has an ID, so that adding an ID keeps old answers.
 * Takes any string: a stored address was made for the passage as it was then.
 */
export function resolveAddress(passage: Passage, address: string): Run | null {
  // No piece begins with "#".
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
  if (last <= first) return null;
  return passage.pieces[first].block === passage.pieces[last].block ? { first, last } : null;
}
