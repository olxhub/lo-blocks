// packages/shared/components/blocks/language-arts/TextSelection/ranges.ts
//
// Yes-or-no questions about ranges of text and runs of pieces.

import { integers } from '@/lib/util';
import type { Run, TextRange } from './types';

/** Do the ranges share any text? */
export const intersect = (a: TextRange, b: TextRange) => a.start < b.end && b.start < a.end;

/** Do the runs share a piece? */
export const meet = (a: Run, b: Run) => a.first <= b.last && b.first <= a.last;

/** Is every piece of the run in one of `runs`? */
export function isCovered({ first, last }: Run, runs: Run[]): boolean {
  return integers(first, last).every(i => runs.some(run => run.first <= i && i <= run.last));
}
