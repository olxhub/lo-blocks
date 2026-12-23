// packages/shared/components/blocks/language-arts/TextSelection/TextSelectionInput.ts
//
// Collects a selection from a passage, optionally in categories. Useful alone
// (ungraded) or under a TextSelectionGrader or TextSelectionCountGrader.

import { z } from 'zod';
import { core, input } from '@/lib/blocks';
import { childParser } from '@/lib/content/parsers';
import * as state from '@/lib/state';
import type { RuntimeProps } from '@/lib/types';
import { stateKeyForGlobalRef } from '@/lib/types/id-grammar';
import { activityOf, loadPassage, passageAttributes } from './authoring';
import { decode, normalize, texts } from './marks';
import type { Activity, Passage, Selection } from './types';

// Interaction state is state: in fields, so that it is logged and can be
// reconstructed.
export const fields = state.fields([
  'selections', // The answer: Selection[], canonical when written
  // Fields belong to a block type, so this exists without categories= too; it
  // is then never written.
  'activeCategory', // Category for new selections
  'gestureAnchor', // Address of the choice a pointer gesture started on, or null
  'mode', // 'mark' or 'read'
]);

/** What a TextSelection grader receives as input. */
export const selectionsSchema = z.array(z.object({ span: z.string(), category: z.string().optional() }));

function selectActivity(reduxState: unknown, props: RuntimeProps): Activity {
  if (!props.target) return activityOf(props, undefined);
  const target = stateKeyForGlobalRef(props.target, props.runtime.ns);
  return activityOf(props, state.valueSelector(props, reduxState, target, { fallback: '' }).value);
}

// Subscribers compare by identity, so equal inputs must give the same array.
const NOTHING: Selection[] = [];
const memo = new WeakMap<Passage, WeakMap<object, Selection[]>>();

function normalized({ passage }: Activity, stored: unknown): Selection[] {
  if (!Array.isArray(stored)) return NOTHING;
  let ofPassage = memo.get(passage);
  if (!ofPassage) memo.set(passage, ofPassage = new WeakMap());
  let selections = ofPassage.get(stored);
  if (!selections) ofPassage.set(stored, selections = normalize(passage, stored));
  return selections;
}

const deps = (reduxState: unknown, props: RuntimeProps) =>
  [selectActivity(reduxState, props), state.decodedFieldSelector(reduxState, props, fields.selections)];

const passageParser = childParser(loadPassage);
passageParser.staticKids = () => [];
passageParser.childMode = 'text';

const TextSelectionInput = core({
  ...passageParser(),
  ...input({ valueSchema: selectionsSchema }),
  name: 'TextSelectionInput',
  description: 'Select words, phrases, sentences or paragraphs in a passage, optionally in categories',
  grammars: ['textSelectionpeg'],
  fields,
  selectors: {
    value: { deps, compute: normalized },
    // Whoever reads the field itself also sees only what the passage supports.
    selections: { deps, compute: normalized },
    // The name that course content uses for texts().
    selectedSegments: {
      deps,
      compute: ({ passage }: Activity, stored: unknown) => texts(passage, decode(passage, stored)),
    },
  },
  locals: {
    getActivity: (props: RuntimeProps, reduxState: unknown) => selectActivity(reduxState, props),
  },
  attributes: z.object(passageAttributes).strict(),
});

export default TextSelectionInput;
