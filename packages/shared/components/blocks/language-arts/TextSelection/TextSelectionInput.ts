// packages/shared/components/blocks/language-arts/TextSelection/TextSelectionInput.ts
//
// The OLX block definition of TextSelectionInput. A TextSelectionInput shows
// a display text in which the learner selects words, phrases, sentences or
// paragraphs, and may give each selected one a category. A TextSelectionInput
// can stand alone, ungraded, or be graded by a TextSelectionGrader or a
// TextSelectionCountGrader. (Terms: model.ts.)
//
// This file declares four things to the lo-blocks platform: the block's OLX
// attributes, the redux fields that hold the learner's answer, the selectors
// through which graders and other blocks read that answer, and the function
// that parses the authored source when course content loads.
//
// A developer new to this directory should read this file first. Below are
// a list of the other files, the path that data takes through them, and the
// invariants that hold across all of them.
//
//   model.ts                 the vocabulary, the data types and small helpers
//   textSelection.pegjs      the grammar of an authored source
//   passage.ts               authored source -> Activity object
//   validation.ts            mistakes in an authored source that the grammar
//                            cannot detect
//   authoring.ts             the OLX attributes shared with
//                            SimpleTextSelection; obtaining the Activity
//                            object for a block
//   ids.ts                   the IDs by which a stored answer refers to tokens
//   selection.ts             the learner's answer: stored form, in-memory
//                            form, edits, and whether a stored answer still
//                            applies
//   grading.ts               comparing an answer with the answer key
//   _TextSelectionInput.tsx  the React component, with _PassageView.tsx,
//                            _annotations.tsx, _SelectableControl.tsx,
//                            _SelectionControls.tsx and useDragSelection.ts
//
// How data moves
//
//   At content load   The OLX text is parsed and checked once
//                     (authoring.loadPassage). The resulting activity is
//                     stored as this block's `kids` and sent to the browser
//                     as JSON.
//   In the browser    authoring.activityOf() hands that activity to the
//                     component. With target= there is none stored: it is
//                     built from the target block's current text, anew at
//                     each call.
//   One edit          field `selection` -> selection.readStored
//                     -> selection.decode -> selection.setRange -> selection.encode
//                     -> selection.toStored -> field `selection`. The
//                     write is in edit() in _TextSelectionInput.tsx, and
//                     nowhere else.
//   Grading           A grader receives this input's `value` selector, which
//                     is the list of selected spans in canonical form, and gets
//                     the activity from locals.getActivity().
//
// Invariants
//
//   1. One source of truth. The answer is the field `selection`. It is
//      written in one place, edit(), and only in canonical form. One answer is
//      one write, and so one event in the log.
//
//   2. Nothing derived is stored. Whatever is shown, graded or exported is
//      computed from the passage and the stored fields when it is needed. No
//      module keeps a cache. The fingerprint in an answer is not an exception:
//      it records the text that the answer was made on, which nothing else
//      stored here does.
//
//   3. Reading never writes. A stored answer may not fit the passage (the
//      content changed, or the value is malformed). It is normalized each
//      time it is read, and the stored value is left as it was.
//
//   4. Interaction state is in fields: activeCategory, gestureAnchor.
//      So it is in the event log and can be replayed.
//
//   5. Two things are not in the log. A drag in progress is local state
//      (useDragSelection.ts), so the log lacks the path of the drag, though the
//      answer still replays exactly. And which control has keyboard focus is
//      not recorded (_SelectionControls.tsx).
//
//   6. The passage can change under a stored answer: an author edits it, or,
//      with target=, the learner does. Two functions then decide what is
//      read, and no other code does.
//
//      selection.migrate() decides whether the stored spans are
//      considered at all. Two rules are kept there, because we expect to
//      experiment: keepWhileIdsExist, in use, considers them always;
//      exactTextOnly considers them only on the text they were made on, which
//      the fingerprint in every answer records. One line picks the rule.
//
//      selection.normalize() then drops each span that this passage cannot hold:
//      an ID refers to nothing, an end is inside a selectable span, or the
//      category is not declared.

import { z } from 'zod';
import { core, input } from '@/lib/blocks';
import { childParser } from '@/lib/content/parsers';
import * as state from '@/lib/state';
import type { RuntimeProps } from '@/lib/types';
import { stateKeyForGlobalRef } from '@/lib/types/id-grammar';
import { activityOf, loadPassage, parsedOf, passageAttributes } from './authoring';
import { decode, readStored, selectedRanges, spansSchema } from './selection';
import type { Activity, Passage, PickRule } from './model';

// Everything this block stores. The first is the answer; the rest is
// interaction state, kept in fields so that it is in the event log.
export const fields = state.fields([
  // The answer, a StoredSelection (model.ts):
  // { spans: [{ first: '#words', last: '#quickly' }, ...], fingerprint: '79c605b3' }.
  'selection',
  // The category that new selections get. Only written when categories= is set.
  'activeCategory',
  // From a press on a selectable span until that gesture ends (useDragSelection.ts):
  // the IDs of that selectable span, { first, last }. Otherwise null.
  'gestureAnchor',
  // TODO(later): the selectable spans a drag has reached. See the HACK in useDragSelection.ts.
  // 'gesturePath',
]);

/** With target=, the current value of the target block. Otherwise undefined. */
function targetTextOf(reduxState: unknown, props: RuntimeProps): unknown {
  if (!props.target) return undefined;
  const target = stateKeyForGlobalRef(props.target, props.runtime.ns);
  return state.valueSelector(props, reduxState, target, { fallback: '' }).value;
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
    state.decodedFieldSelector(reduxState, props, fields.selection),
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
  ...input({ valueSchema: spansSchema }),
  name: 'TextSelectionInput',
  description: 'Select words, phrases, sentences or paragraphs in a passage, optionally in categories',
  grammars: ['textSelectionpeg'],
  fields,
  selectors: {
    // The answer as graders and `@id.value` see it: the canonical list of the
    // spans selected in the current passage. The fingerprint is bookkeeping for
    // storage and is left out.
    value: derived(readStored),
    // A read of the field by name gets the same list, never the stored object.
    selection: derived(readStored),
    // The selected texts: ['Learners', 'words quickly']. Course content reads
    // this by name, so the name is public.
    selectedSegments: derived((passage, stored) =>
      selectedRanges(passage, decode(passage, readStored(passage, stored))).map(({ text }) => text)),
  },
  locals: {
    getActivity: (props: RuntimeProps, reduxState: unknown) => selectActivity(reduxState, props),
  },
  attributes: z.object(passageAttributes).strict(),
});

export default TextSelectionInput;
