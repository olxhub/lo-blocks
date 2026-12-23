// packages/shared/components/blocks/language-arts/TextSelection/useMarks.ts
//
// The learner's answer as marks, and the one way to change it.

import { useFieldState } from '@/lib/state';
import type { RuntimeProps } from '@/lib/types';
import { decode, encode, setRange } from './marks';
import type { Passage, Selection } from './types';

const NOTHING: Selection[] = [];

/**
 * `edit` starts from the marks as rendered. The store takes a write, and React
 * renders it, in microtasks, so before the browser's next event.
 */
export function useMarks(props: RuntimeProps, passage: Passage) {
  const [selections, setSelections] = useFieldState(props, props.fields.selections, NOTHING) as
    [Selection[], (next: Selection[]) => void];
  const marks = decode(passage, selections);
  const edit = (from: number, to: number, value: string | null) => {
    const next = encode(passage, setRange(passage, marks, from, to, value));
    // The platform logs every write, changed or not.
    if (JSON.stringify(next) !== JSON.stringify(selections)) setSelections(next);
  };
  return { marks, edit };
}
