// packages/shared/components/blocks/language-arts/TextSelection/TextSelectionInput.ts
//
// Collects a selection from a passage, optionally in categories. Useful alone
// (ungraded) or under a TextSelectionGrader or TextSelectionCountGrader.
//
//   Content load   OLX text -> authoring.loadPassage -> passage.parse -> passage.buildActivity
//                  -> Activity, kept as this block's `kids` (JSON from server to browser).
//   Browser        authoring.activityOf() -> _TextSelectionInput.tsx. With target= there
//                  are no kids: the activity is built from the target's text as it changes.
//   Graders        inputApi.getActivity(); their `input` is selectors.value, so normalized.
//   The answer     field `selections` -> standingAnswerOf -> marks.decode -> Marks
//                  -> marks.setRange -> marks.encode -> field `selections`
//                  (_TextSelectionInput.tsx).
//
// Invariants
//   1. The stored answer, field `selections`, is the single source of truth. It is
//      written in one place, edit() in _TextSelectionInput.tsx, and only as a
//      canonical value (marks.encode).
//   2. Everything shown, graded or exported is derived from the passage and the
//      stored fields when it is needed. Nothing derived is stored, and no module
//      keeps a cache.
//   3. Reading never writes. A stored answer that the passage does not support
//      is normalized as it is read, and stays as it was stored.
//   4. Interaction state is in fields (activeCategory, view, gestureAnchor), so
//      it is in the log.
//   5. The exception is a drag in progress, which is local state (useGesture.ts).
//      It costs the log the path of the drag; the answer still replays exactly.
//      Which control has the focus is not in the log either (_Controls.tsx).
//   6. With target=, an answer is valid only on exactly the text it was made on.
//      Field `targetTextFingerprint` names that text. Where it is not the
//      fingerprint of the target's current text, or is missing, the stored
//      answer is read as no selections by everything (standingAnswerOf), and
//      stays stored. When the text is that text again, so is the answer.
//      The field is written only when an answer is made on another text than
//      the stored one, so not at every change of the answer: just after
//      `selections`, in the same handler. Between the two writes a new answer
//      is beside the fingerprint of another text, and reads as empty, never as
//      an answer on the wrong text. An answer on the same text needs no second
//      write: the fingerprint beside it is already right. An authored passage
//      has no such field: its answer is checked against the passage alone (3).

import { z } from 'zod';
import { core, input } from '@/lib/blocks';
import { childParser } from '@/lib/content/parsers';
import * as state from '@/lib/state';
import type { RuntimeProps } from '@/lib/types';
import { stateKeyForGlobalRef } from '@/lib/types/id-grammar';
import {
  activityOf, fingerprintOf, loadPassage, parsedOf, passageAttributes,
} from './authoring';
import { decode, normalize, selectedRanges } from './marks';
import type { Activity, Passage, PickRule } from './types';

// Interaction state is in fields too, so that it is logged.
export const fields = state.fields([
  'selections', // The answer: Selection[], canonical when written
  'targetTextFingerprint', // With target= only: which text `selections` were made on
  'activeCategory', // Category for new selections; never written without categories=
  'gestureAnchor', // Address of the choice a pointer gesture started on, or null
  // 'gesturePath', // TODO(later): the choices a drag has reached; see the HACK in useGesture.ts
  'view', // 'mark' or 'read'
]);

/**
 * What a TextSelection grader receives as input. `span` is any string here, not
 * an Address (types.ts): this also describes what storage may hold.
 */
export const selectionsSchema = z.array(z.object({
  span: z.string(),
  category: z.string().optional(),
}));

/** With target=, the passage is the target's current value, read from the store. */
function targetTextOf(reduxState: unknown, props: RuntimeProps): unknown {
  if (!props.target) return undefined;
  const target = stateKeyForGlobalRef(props.target, props.runtime.ns);
  return state.valueSelector(props, reduxState, target, { fallback: '' }).value;
}

/**
 * The stored answer if it stands, and otherwise none. With target= it stands
 * only on the text it was made on (invariant 6). The same array until a field
 * or the text changes, so it can be a dep. Hashes the text at each call.
 */
function standingAnswerOf(reduxState: unknown, props: RuntimeProps): unknown {
  const stored = state.decodedFieldSelector(reduxState, props, fields.selections);
  if (!props.target) return stored;
  const madeOn = state.decodedFieldSelector(reduxState, props, fields.targetTextFingerprint);
  return madeOn === fingerprintOf(targetTextOf(reduxState, props)) ? stored : undefined;
}

const selectActivity = (reduxState: unknown, props: RuntimeProps): Activity =>
  activityOf(parsedOf(props), targetTextOf(reduxState, props), props.pick, props.categories);

/**
 * A selector of something derived from the passage and the stored answer.
 * Its deps are what those two are made from: content, attributes and values
 * of the store, each the same object or string until it changes. A subscribed
 * read (useFieldSelector) gates on them and computes after the gate, so it
 * gets the same result until one changes. Any other read (valueSelector:
 * graders, useValue, `@id.value`) computes at each call and gets an equal one.
 */
const derived = <T>(from: (passage: Passage, stored: unknown) => T) => ({
  deps: (reduxState: unknown, props: RuntimeProps) => [
    parsedOf(props),
    targetTextOf(reduxState, props),
    props.pick,
    props.categories,
    standingAnswerOf(reduxState, props),
  ],
  compute: (
    parsed: Activity | null, targetText: unknown, pick: PickRule, categories: string | undefined,
    stored: unknown,
  ) => from(activityOf(parsed, targetText, pick, categories).passage, stored),
});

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
    value: derived(normalize),
    // Whoever reads the field itself also sees only what the passage supports.
    selections: derived(normalize),
    // Course content uses this name, so it is public.
    selectedSegments: derived((passage, stored) =>
      selectedRanges(passage, decode(passage, stored)).map(({ text }) => text)),
  },
  locals: {
    getActivity: (props: RuntimeProps, reduxState: unknown) => selectActivity(reduxState, props),
  },
  attributes: z.object(passageAttributes).strict(),
});

export default TextSelectionInput;
