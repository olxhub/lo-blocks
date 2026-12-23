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
// Later: pieces within a word, as "weed/e" and "weed.2/e.1"; stable IDs from
// the text CRDT for learners' text.

import type { Passage, Run } from './types';

interface PieceIds {
  /** By piece index. */
  ids: string[];
  byId: Map<string, number>;
}

const memo = new WeakMap<Passage, PieceIds>();

/**
 * The text of a piece, and for the second and later pieces with that text, a
 * count: "went", "went.1". A text that itself ends like a count always gets
 * one ("3.5.0"), so that an ID ending in ".digits" always ends in a count.
 */
function pieceIds(passage: Passage): PieceIds {
  const known = memo.get(passage);
  if (known) return known;
  const seen = new Map<string, number>();
  const ids = passage.pieces.map(({ start, end }) => {
    const text = passage.text.slice(start, end).normalize('NFC');
    const count = seen.get(text) ?? 0;
    seen.set(text, count + 1);
    return count > 0 || /\.[0-9]+$/.test(text) ? `${text}.${count}` : text;
  });
  const result = { ids, byId: new Map(ids.map((id, i) => [id, i])) };
  memo.set(passage, result);
  return result;
}

export function addressOf(passage: Passage, { first, last }: Run): string {
  const named = passage.key.find(run => run.id && run.first === first && run.last === last);
  if (named) return `#${named.id}`;
  const { ids } = pieceIds(passage);
  return first === last ? ids[first] : `${ids[first]} ${ids[last]}`;
}

/**
 * Strict: only what addressOf writes resolves. The one alias is the piece-ID
 * form of a run that has an author ID, so that adding an ID keeps old answers.
 */
export function resolve(passage: Passage, address: string): Run | null {
  // No piece begins with "#".
  if (address.startsWith('#')) {
    const named = passage.key.find(run => run.id === address.slice(1));
    return named ? { first: named.first, last: named.last } : null;
  }
  const { byId } = pieceIds(passage);
  const [first, last, ...rest] = address.split(' ').map(id => byId.get(id));
  if (first === undefined || rest.length) return null;
  if (!address.includes(' ')) return { first, last: first };
  if (last === undefined || last <= first) return null;
  return passage.pieces[first].block === passage.pieces[last].block ? { first, last } : null;
}
