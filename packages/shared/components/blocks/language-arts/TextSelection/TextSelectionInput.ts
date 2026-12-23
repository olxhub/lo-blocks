// packages/shared/components/blocks/language-arts/TextSelection/TextSelectionInput.ts
//
// Collects a selection from a passage, optionally in categories. Useful alone
// (ungraded) or under a TextSelectionGrader or TextSelectionCountGrader.
//
//   Content load   OLX text -> authoring.loadPassage -> passage.parse -> passage.buildActivity
//                  -> Activity, kept as this block's `kids` (JSON from server to browser).
//   Browser        authoring.activityOf(props) -> _TextSelectionInput.tsx. With target= there
//                  are no kids: the activity is built from the target's text as it changes.
//   Graders        inputApi.getActivity(); their `input` is selectors.value, so normalized.
//   The answer     field `selections` -> marks.decode -> Marks -> marks.setRange
//                  -> marks.encode -> field `selections` (_TextSelectionInput.tsx).

import { z } from 'zod';
import { core, input } from '@/lib/blocks';
import { childParser } from '@/lib/content/parsers';
import * as state from '@/lib/state';
import type { RuntimeProps } from '@/lib/types';
import { stateKeyForGlobalRef } from '@/lib/types/id-grammar';
import { activityOf, loadPassage, passageAttributes } from './authoring';
import { decode, normalize, selectedRanges } from './marks';
import type { Activity, Passage, Selection } from './types';

// Interaction state is in fields too, so that it is logged.
export const fields = state.fields([
  'selections', // The answer: Selection[], canonical when written
  'activeCategory', // Category for new selections; never written without categories=
  'gestureAnchor', // Address of the choice a pointer gesture started on, or null
  'view', // 'mark' or 'read'
]);

/** What a TextSelection grader receives as input. */
export const selectionsSchema = z.array(z.object({
  span: z.string(),
  category: z.string().optional(),
}));

/** With target=, the passage is the target's current value, read from the store. */
function selectActivity(reduxState: unknown, props: RuntimeProps): Activity {
  if (!props.target) return activityOf(props, undefined);
  const target = stateKeyForGlobalRef(props.target, props.runtime.ns);
  return activityOf(props, state.valueSelector(props, reduxState, target, { fallback: '' }).value);
}

// Subscribers compare by identity, so equal inputs must give the same array.
const NO_SELECTIONS: Selection[] = [];
const normalizedByPassage = new WeakMap<Passage, WeakMap<object, Selection[]>>();

function memoNormalize({ passage }: Activity, stored: unknown): Selection[] {
  if (!Array.isArray(stored)) return NO_SELECTIONS;
  let ofPassage = normalizedByPassage.get(passage);
  if (!ofPassage) {
    ofPassage = new WeakMap();
    normalizedByPassage.set(passage, ofPassage);
  }
  let selections = ofPassage.get(stored);
  if (!selections) {
    selections = normalize(passage, stored);
    ofPassage.set(stored, selections);
  }
  return selections;
}

const deps = (reduxState: unknown, props: RuntimeProps) =>
  [selectActivity(reduxState, props), state.decodedFieldSelector(reduxState, props, fields.selections)];

const passageParser = childParser(loadPassage);
// The kids are data, not blocks: there are none to serve along with this one.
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
    // What graders and `@id.value` get.
    value: { deps, compute: memoNormalize },
    // Whoever reads the field itself also sees only what the passage supports.
    selections: { deps, compute: memoNormalize },
    // Course content uses this name, so it is public.
    selectedSegments: {
      deps,
      compute: ({ passage }: Activity, stored: unknown) =>
        selectedRanges(passage, decode(passage, stored)).map(({ text }) => text),
    },
  },
  locals: {
    getActivity: (props: RuntimeProps, reduxState: unknown) => selectActivity(reduxState, props),
  },
  attributes: z.object(passageAttributes).strict(),
});

export default TextSelectionInput;
