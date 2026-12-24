// packages/shared/components/blocks/language-arts/TextSelection/ranges.ts
//
// Yes-or-no questions about ranges of text and spans of tokens.

import { integers } from '@/lib/util';
import type { TokenSpan, TextRange } from './types';

/** Do the ranges share any text? */
export const intersect = (a: TextRange, b: TextRange) => a.start < b.end && b.start < a.end;

/** Do the token spans share a token? */
export const meet = (a: TokenSpan, b: TokenSpan) => a.first <= b.last && b.first <= a.last;

/** Is every token of the token span in one of `tokenSpans`? */
export function isCovered({ first, last }: TokenSpan, tokenSpans: TokenSpan[]): boolean {
  return integers(first, last).every(i =>
    tokenSpans.some(tokenSpan => tokenSpan.first <= i && i <= tokenSpan.last));
}
