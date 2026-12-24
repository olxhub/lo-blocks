// packages/shared/components/blocks/language-arts/TextSelection/indices.ts
//
// Where a TokenIndex or a SelectableIndex comes from (types.ts): the array it
// points into. Every cast from a plain number is in this file, but for the
// two places that read back an index this block wrote (marks.ts, useGesture.ts).
//
// Deliberately small. There is no arithmetic on indices: code that needs some
// does it on plain numbers, and gets indices back from one of these.

import { integers } from '@/lib/util';
import type { SelectableIndex, SelectableSpan, Token, TokenIndex } from './types';

const indicesOf = <Index extends number>(items: readonly unknown[]) =>
  items.map((_, i) => i as Index);

function find<Item, Index extends number>(items: Item[], test: (item: Item) => boolean) {
  const found = items.findIndex(test);
  return found < 0 ? null : found as Index;
}

/** Every index of `tokens`, ascending. */
export const tokenIndices = (tokens: Token[]) => indicesOf<TokenIndex>(tokens);

/** Every index of `selectables`, ascending. */
export const selectableIndices = (selectables: SelectableSpan[]) =>
  indicesOf<SelectableIndex>(selectables);

/** The index of the first token that passes, or null. */
export const findToken = (tokens: Token[], test: (token: Token) => boolean) =>
  find<Token, TokenIndex>(tokens, test);

/** The index of the first selectable span that passes, or null. */
export const findSelectable = (
  selectables: SelectableSpan[], test: (selectable: SelectableSpan) => boolean,
) => find<SelectableSpan, SelectableIndex>(selectables, test);

/**
 * The selectable spans from one index through another, in either order. The
 * ends are plain numbers, and may be outside the array: what exists is
 * returned.
 */
export function selectablesBetween(
  selectables: SelectableSpan[], from: number, to: number,
): SelectableIndex[] {
  const lowest = Math.max(Math.min(from, to), 0);
  const highest = Math.min(Math.max(from, to), selectables.length - 1);
  return integers(lowest, highest) as SelectableIndex[];
}
