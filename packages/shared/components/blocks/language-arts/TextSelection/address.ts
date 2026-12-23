// packages/shared/components/blocks/language-arts/TextSelection/address.ts
//
// Addresses: the canonical name of a run, as stored in a selection. The only
// code that knows how they are spelled.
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

import type { Passage, Run } from './types';

interface PieceNames {
  /** By piece index. */
  names: string[];
  indexByName: Map<string, number>;
}

// A Passage is never mutated, so its identity is a key.
const namesByPassage = new WeakMap<Passage, PieceNames>();

/**
 * The name of a piece is its text; the second and later pieces with one text
 * also get their occurrence, from 0: "went", "went.1". A text that itself ends
 * in ".digits" always gets one ("3.5.0"), so that a final ".digits" is always
 * an occurrence.
 */
function pieceNames(passage: Passage): PieceNames {
  const known = namesByPassage.get(passage);
  if (known) return known;
  const seen = new Map<string, number>();
  const names = passage.pieces.map(({ start, end }) => {
    // Composed and decomposed forms of one word are one name.
    const text = passage.text.slice(start, end).normalize('NFC');
    const occurrence = seen.get(text) ?? 0;
    seen.set(text, occurrence + 1);
    return occurrence > 0 || /\.[0-9]+$/.test(text) ? `${text}.${occurrence}` : text;
  });
  const result = { names, indexByName: new Map(names.map((name, i) => [name, i])) };
  namesByPassage.set(passage, result);
  return result;
}

/**
 * The address of a run: "#id" if it is exactly a key run with an ID, otherwise
 * the names of its first and last pieces. The pieces between are not written.
 */
export function addressOf(passage: Passage, { first, last }: Run): string {
  const named = passage.key.find(run => run.id && run.first === first && run.last === last);
  if (named) return `#${named.id}`;
  const { names } = pieceNames(passage);
  return first === last ? names[first] : `${names[first]} ${names[last]}`;
}

/**
 * Strict: only what addressOf writes resolves. The one alias is the address by
 * pieces of a run that has an ID, so that adding an ID keeps old answers.
 */
export function resolveAddress(passage: Passage, address: string): Run | null {
  // No piece begins with "#".
  if (address.startsWith('#')) {
    const named = passage.key.find(run => run.id === address.slice(1));
    return named ? { first: named.first, last: named.last } : null;
  }
  const { indexByName } = pieceNames(passage);
  const [first, last, ...rest] = address.split(' ').map(name => indexByName.get(name));
  if (first === undefined || rest.length) return null;
  if (!address.includes(' ')) return { first, last: first };
  if (last === undefined || last <= first) return null;
  return passage.pieces[first].block === passage.pieces[last].block ? { first, last } : null;
}
