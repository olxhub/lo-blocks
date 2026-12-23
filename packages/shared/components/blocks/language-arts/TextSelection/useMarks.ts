// packages/shared/components/blocks/language-arts/TextSelection/useMarks.ts
//
// The learner's answer as marks, and the one way to change it.

import { useEffect, useRef } from 'react';
import { useFieldState } from '@/lib/state';
import type { RuntimeProps } from '@/lib/types';
import { decode, encode, setRange, type Marks } from './marks';
import type { Passage, Selection } from './types';

const NOTHING: Selection[] = [];

const same = (a: Selection[], b: Selection[]) => JSON.stringify(a) === JSON.stringify(b);

export function useMarks(props: RuntimeProps, passage: Passage) {
  const [selections, setSelections] = useFieldState(props, props.fields.selections, NOTHING) as
    [Selection[], (next: Selection[]) => void];

  // Writes reach the store asynchronously. Until they do, a further change has
  // to start from the last value written, or two quick clicks lose the first;
  // and it is displayed, or a released drag would flash its old state.
  const inFlight = useRef<Selection[][]>([]);
  useEffect(() => {
    // Not found: written elsewhere, or for another passage. The store wins.
    const arrived = inFlight.current.findLastIndex(written => same(written, selections));
    inFlight.current = arrived < 0 ? [] : inFlight.current.slice(arrived + 1);
  }, [selections]);

  const latest = () => inFlight.current.at(-1) ?? selections;

  return {
    /** As of this render. */
    marks: decode(passage, latest()),
    /** As of the call, for handlers. */
    latestMarks: (): Marks => decode(passage, latest()),
    edit: (from: number, to: number, value: string | null) => {
      const next = encode(passage, setRange(passage, decode(passage, latest()), from, to, value));
      // The platform logs every write, changed or not.
      if (same(next, latest())) return;
      inFlight.current.push(next);
      setSelections(next);
    },
  };
}
