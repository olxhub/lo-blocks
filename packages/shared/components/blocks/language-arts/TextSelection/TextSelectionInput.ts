// packages/shared/components/blocks/language-arts/TextSelection/TextSelectionInput.ts
//
// The block definition of TextSelectionInput: a passage in which the learner
// selects words, phrases, sentences or paragraphs, optionally sorting them
// into categories. It can stand alone, ungraded, or sit under a
// TextSelectionGrader or TextSelectionCountGrader.
//
// This file is the place to start reading the block. It says what is stored
// and what may be relied on. The other files, by what they do:
//
//   textSelection.pegjs      the authoring format's grammar
//   passage.ts               source -> activity, the model everything reads
//   validation.ts            authoring mistakes the grammar cannot see
//   address.ts               how a stored answer names text
//   marks.ts                 the answer: stored form, in-memory form, edits
//   grading.ts               comparing an answer with the key
//   authoring.ts             attributes; where the activity comes from
//   _TextSelectionInput.tsx  the component, with _PassageView, _annotations,
//                            _ChoiceControl, _Controls and useGesture
//
// How data moves
//
//   At content load   The OLX text is parsed and checked once
//                     (authoring.loadPassage). The resulting activity is
//                     stored as this block's `kids` and sent to the browser
//                     as JSON.
//   In the browser    authoring.activityOf() hands that activity to the
//                     component. With target= there is none stored: it is
//                     built from the target block's text whenever that
//                     changes.
//   One edit          field `selections` -> marks.decode -> marks.setRange
//                     -> marks.encode -> field `selections`. This happens
//                     in edit() in _TextSelectionInput.tsx, and nowhere else.
//   Grading           A grader receives this input's `value` selector, which
//                     is the answer in canonical form, and gets the activity
//                     from locals.getActivity().
//
// Invariants
//
//   1. One source of truth. The answer is the field `selections`. It is
//      written in one place, edit(), and only in canonical form.
//
//   2. Nothing derived is stored. Whatever is shown, graded or exported is
//      computed from the passage and the stored fields when it is needed. No
//      module keeps a cache.
//
//   3. Reading never writes. A stored answer may not fit the passage (the
//      content changed, or the value is malformed). It is normalized each
//      time it is read, and the stored value is left as it was.
//
//   4. Interaction state is in fields: activeCategory, view, gestureAnchor.
//      So it is in the event log and can be replayed.
//
//   5. Two things are not in the log. A drag in progress is local state
//      (useGesture.ts), so the log lacks the path of the drag, though the
//      answer still replays exactly. And which control has keyboard focus is
//      not recorded (_Controls.tsx).
//
//   6. With target=, an answer is valid only for exactly the text it was made
//      on. The passage there is another block's text, which the learner may
//      still be editing, and the same address could come to mean different
//      words.
//
//      The field `targetTextFingerprint` holds a hash of the text the answer
//      was made on. If it is missing, or is not the hash of the target's
//      current text, every reader sees no selections (standingAnswerOf). The
//      stored answer is left alone, and counts again if the text returns to
//      what it was.
//
//      The fingerprint is written only when an answer is made on a different
//      text from the one recorded, not at every change. It is written just
//      after `selections`, in the same handler. Between those two writes the
//      new answer sits beside the old text's fingerprint, and so reads as
//      empty. It can never read as an answer on the wrong text.
//
//      An authored passage has no fingerprint. Its answer is checked against
//      the passage alone, by invariant 3.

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

// Everything this block stores. The first is the answer; the rest is
// interaction state, kept in fields so that it is in the event log.
export const fields = state.fields([
  // The answer: [{ span: 'words quickly', category?: 'noun' }, ...]. Always
  // written in canonical form (marks.encode).
  'selections',
  // With target= only: a hash of the text that `selections` was made on.
  'targetTextFingerprint',
  // The category that new selections get. Only written when categories= is set.
  'activeCategory',
  // While a mouse button is down on a choice: that choice's address. Otherwise null.
  'gestureAnchor',
  // TODO(later): the choices a drag has reached. See the HACK in useGesture.ts.
  // 'gesturePath',
  // 'mark' or 'read': which of the two views is shown.
  'view',
]);

/**
 * The shape of this input's value, which is what a grader receives. `span` is
 * a plain string here and not an Address (types.ts), because the same schema
 * describes what storage may hold, and stored strings are not trusted.
 */
export const selectionsSchema = z.array(z.object({
  span: z.string(),
  category: z.string().optional(),
}));

/** With target=, the current value of the target block. Otherwise undefined. */
function targetTextOf(reduxState: unknown, props: RuntimeProps): unknown {
  if (!props.target) return undefined;
  const target = stateKeyForGlobalRef(props.target, props.runtime.ns);
  return state.valueSelector(props, reduxState, target, { fallback: '' }).value;
}

/**
 * The stored answer, or undefined where it must be ignored: with target=,
 * when the target's text is not the text the answer was made on (invariant 6).
 *
 * Returns the same array until a field or the text changes, so it can be a
 * selector dependency. It hashes the target's text at every call.
 */
function standingAnswerOf(reduxState: unknown, props: RuntimeProps): unknown {
  const stored = state.decodedFieldSelector(reduxState, props, fields.selections);
  if (!props.target) return stored;
  const madeOn = state.decodedFieldSelector(reduxState, props, fields.targetTextFingerprint);
  return madeOn === fingerprintOf(targetTextOf(reduxState, props)) ? stored : undefined;
}

/** The activity, for graders (locals.getActivity). */
const selectActivity = (reduxState: unknown, props: RuntimeProps): Activity =>
  activityOf(parsedOf(props), targetTextOf(reduxState, props), props.pick, props.categories);

/**
 * Makes a selector for something computed from the passage and the stored
 * answer, in the platform's { deps, compute } form.
 *
 * `deps` lists what the passage and the answer are made from: content,
 * attributes, and values in the store. Each keeps its identity until it
 * changes. A subscribed read (useFieldSelector) therefore recomputes only
 * when one of them changes, and otherwise returns the same object as before.
 * Other reads (graders, useValue, `@id.value`) compute at every call and get
 * an equal result, though not the same object.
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
// This block's kids are the activity, which is data. It has no child blocks
// for the platform to load along with it.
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
    // The answer as graders and `@id.value` see it: always canonical.
    value: derived(normalize),
    // A read of the field by name gets the same canonical value, never the raw one.
    selections: derived(normalize),
    // The selected texts: ['Learners', 'words quickly']. Course content reads
    // this by name, so the name is public.
    selectedSegments: derived((passage, stored) =>
      selectedRanges(passage, decode(passage, stored)).map(({ text }) => text)),
  },
  locals: {
    getActivity: (props: RuntimeProps, reduxState: unknown) => selectActivity(reduxState, props),
  },
  attributes: z.object(passageAttributes).strict(),
});

export default TextSelectionInput;
