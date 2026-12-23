// packages/shared/components/blocks/language-arts/TextSelection/indices.ts
//
// Where a PieceIndex or a ChoiceIndex comes from (types.ts): the array it
// points into. Every cast from a plain number is in this file, but for the
// two places that read back an index this block wrote (marks.ts, useGesture.ts).
//
// Deliberately small. There is no arithmetic on indices: code that needs some
// does it on plain numbers, and gets indices back from one of these.

import { integers } from '@/lib/util';
import type { Choice, ChoiceIndex, Piece, PieceIndex } from './types';

const indicesOf = <Index extends number>(items: readonly unknown[]) =>
  items.map((_, i) => i as Index);

function find<Item, Index extends number>(items: Item[], test: (item: Item) => boolean) {
  const found = items.findIndex(test);
  return found < 0 ? null : found as Index;
}

/** Every index of `pieces`, ascending. */
export const pieceIndices = (pieces: Piece[]) => indicesOf<PieceIndex>(pieces);

/** Every index of `choices`, ascending. */
export const choiceIndices = (choices: Choice[]) => indicesOf<ChoiceIndex>(choices);

/** The first piece that passes, or null. */
export const findPiece = (pieces: Piece[], test: (piece: Piece) => boolean) =>
  find<Piece, PieceIndex>(pieces, test);

/** The first choice that passes, or null. */
export const findChoice = (choices: Choice[], test: (choice: Choice) => boolean) =>
  find<Choice, ChoiceIndex>(choices, test);

/**
 * The choices from one index through another, in either order. The ends are
 * plain numbers, and may be outside the array: what exists is returned.
 */
export function choicesBetween(choices: Choice[], from: number, to: number): ChoiceIndex[] {
  const lowest = Math.max(Math.min(from, to), 0);
  const highest = Math.min(Math.max(from, to), choices.length - 1);
  return integers(lowest, highest) as ChoiceIndex[];
}
