// packages/shared/components/blocks/language-arts/TextSelection/grading.ts
//
// Compares one LearnerSelection with the answer key, and computes a score
// and feedback messages from that comparison. (Terms: model.ts.) The
// functions are pure and do not depend on the lo-blocks platform.
//
// Two files call these functions: TextSelectionGrader.ts, to grade, and
// _TextSelectionInput.tsx, to get the ranges of the correct answer when a
// grader reveals the correct answer (_SelectableText.tsx draws the ranges).
// Neither file compares a LearnerSelection with the answer key itself.
//
//   Passage, LearnerSelection  --computeStats()-->  Stats  --scoreOf()------>  score
//                                                          --feedbackFor()-->  feedback
//
// computeStats() counts how many required KeySpans the learner found and
// how many selected SelectableSpans are wrong. scoreOf() converts those
// counts into a score from 0 to 1, by the rule that the OLX attribute
// scoring= of TextSelectionGrader names. feedbackFor() returns the authored
// feedback messages whose conditions those counts meet.
//
// Score and feedback are both computed from one Stats, so they cannot
// contradict each other.
//
// Example. With the AuthoredSource
//
//   [Feedback] helps [learners] when it is ~~frequent~~ and {really} timely.
//
// two KeySpans are required, "frequent" is a decoy, and "really" is optional. A
// learner who selects "Feedback", "frequent" and "really" has
//
//   selected 3   required 2   found 1   errors 1
//
// "really" costs nothing, and would earn nothing either.
//
// The three values of scoring= are a prototype, to be revisited once usage
// shows what instructors want.
//
// TODO(later), each as another grader:
//   - every SelectableSpan has to be given a Category;
//   - a selection that counts only if another one is right, as evidence for a claim;
//   - credit by how near the selection is to a target range.

import {
  countSelected, isSelected, selectedRanges, toLearnerSelection, type LearnerSelection,
  type SelectedRange,
} from './selection';
import {
  meet, NO_CATEGORY, selectableSpanIndices, type Activity, type Condition, type KeySpan,
  type Passage, type SelectableSpan, type SelectableSpanIndex, type TokenSpan,
} from './model';

/** The values of the grader's scoring= attribute. See scoreOf(). */
export const SCORING = ['rightMinusWrong', 'exact', 'weighted'] as const;
export type Scoring = typeof SCORING[number];

/**
 * The counts that score and feedback are computed from.
 *
 * The units differ on purpose. `required` and `found` count KeySpans, because
 * the author bracketed KeySpans: a three-word phrase is one thing to find.
 * `selected` and `errors` count SelectableSpans, because that is what the
 * learner clicks.
 */
export interface Stats {
  /** SelectableSpans the learner has selected. */
  selected: number;
  /** Required KeySpans. */
  required: number;
  /** Required KeySpans selected in full, in their Category if they have one. */
  found: number;
  /**
   * Selected SelectableSpans that are wrong: neutral or decoy text, or
   * required text put in the wrong Category. One error per SelectableSpan,
   * however many Categories it is in. Optional text is never an error.
   */
  errors: number;
  /**
   * SpanIds of the KeySpans whose authored note should be shown. A required
   * KeySpan's note shows once the whole KeySpan is found; an optional or decoy
   * KeySpan's note shows as soon as any part of it is selected.
   */
  notedIds: string[];
}

export function computeStats(passage: Passage, selection: LearnerSelection): Stats {
  const required = passage.key.filter(keySpan => keySpan.role === 'required');
  const isFound = (keySpan: KeySpan) =>
    selectableSpansOf(passage, keySpan).every(selectableSpanIndex =>
      isSelected(selection, selectableSpanIndex, keySpan.category));
  // Neutral and decoy SelectableSpans are wrong; optional ones are not. A
  // required SelectableSpan is wrong only if the key wants a Category for it
  // and the learner has put it in a different one.
  const isWrong = (selectableSpanIndex: SelectableSpanIndex) => {
    const selectable = passage.selectableSpans[selectableSpanIndex];
    if (selectable.role !== 'required') return selectable.role !== 'optional';
    const wanted = requiredCategoryOf(passage, selectable);
    return wanted !== undefined && passage.categories.some(category =>
      category !== wanted && isSelected(selection, selectableSpanIndex, category));
  };
  const wrong = selectableSpanIndices(passage.selectableSpans).filter(selectableSpanIndex =>
    isSelected(selection, selectableSpanIndex) && isWrong(selectableSpanIndex));
  // A note on a required phrase usually says "yes, because...", so it waits
  // until the whole phrase is found.
  const isNoted = (keySpan: KeySpan) => (keySpan.role === 'required'
    ? isFound(keySpan)
    : selectableSpansOf(passage, keySpan).some(selectableSpanIndex => isSelected(selection, selectableSpanIndex)));
  return {
    selected: countSelected(selection),
    required: required.length,
    found: required.filter(isFound).length,
    errors: wrong.length,
    notedIds: passage.key.flatMap(keySpan => (keySpan.id && isNoted(keySpan) ? [keySpan.id] : [])),
  };
}

/** The SelectableSpans that share a Token with `tokenSpan`. */
const selectableSpansOf = ({ selectableSpans }: Passage, tokenSpan: TokenSpan) =>
  selectableSpanIndices(selectableSpans).filter(selectableSpanIndex =>
    meet(selectableSpans[selectableSpanIndex], tokenSpan));

/**
 * The Category the key requires for a SelectableSpan. Undefined if any
 * Category would do. There is at most one: validation.checkSelectableSpans()
 * refuses a SelectableSpan that is required in two.
 */
const requiredCategoryOf = ({ key }: Passage, selectable: TokenSpan) =>
  key.find(keySpan => keySpan.role === 'required' && keySpan.category && meet(keySpan, selectable))?.category;

/**
 * The correct answer as a LearnerSelection: every required SelectableSpan, in the Category
 * the key requires for it. Used to show the correct answer, never stored.
 *
 * Where the key requires no particular Category, the member has NO_CATEGORY,
 * even in a Passage that declares Categories. Picking one would tell the
 * learner that the Category matters there, and would merge the SelectableSpan
 * into a neighbouring TokenSpan where it does.
 */
export function correctSelection(passage: Passage): LearnerSelection {
  const required = passage.selectableSpans.filter(selectable => selectable.role === 'required');
  return toLearnerSelection(passage, required.map(selectable => ({
    tokenSpan: selectable,
    category: requiredCategoryOf(passage, selectable) ?? NO_CATEGORY,
  })));
}

/** A range to highlight when the correct answer is shown, and what the key says about it. */
export interface AnswerRange extends SelectedRange {
  role: Exclude<SelectableSpan['role'], 'neutral'>;
}

/**
 * Everything to highlight when the correct answer is shown, in the order of the DisplayText: required
 * text (the correct answer), optional text (allowed, not needed) and decoys
 * (tempting, wrong). The ranges follow SelectableSpans, as selections do, and
 * do not overlap.
 */
export function answerRanges(passage: Passage): AnswerRange[] {
  const withRole = (role: AnswerRange['role'], selection: LearnerSelection) =>
    selectedRanges(passage, selection).map(range => ({ ...range, role }));
  const selectableSpansOfRole = (role: SelectableSpan['role']) => {
    const selectableSpans = passage.selectableSpans.filter(selectable => selectable.role === role);
    return toLearnerSelection(passage, selectableSpans.map(tokenSpan => ({ tokenSpan, category: NO_CATEGORY })));
  };
  return [
    ...withRole('required', correctSelection(passage)),
    ...withRole('optional', selectableSpansOfRole('optional')),
    ...withRole('decoy', selectableSpansOfRole('decoy')),
  ].sort((a, b) => a.start - b.start);
}

/**
 * The score, as a fraction from 0 to 1. Null if the key requires nothing, so
 * there is nothing to grade.
 *
 *   rightMinusWrong  (found - errors) / required, not below 0
 *   exact            1 if everything is found with no errors, otherwise 0
 *   weighted         (found - penalty * errors) / required, not below 0
 *
 * With found 1, errors 1, required 2 (the example at the top): 0, 0, and
 * 0.25 at penalty 0.5.
 */
export function scoreOf(
  { required, found, errors }: Stats, scoring: Scoring, penalty: number,
): number | null {
  if (required === 0) return null;
  switch (scoring) {
    case 'rightMinusWrong': return Math.max(found - errors, 0) / required;
    case 'exact': return found === required && errors === 0 ? 1 : 0;
    case 'weighted': return Math.max(0, (found - penalty * errors) / required);
  }
}

const COMPARE = {
  '>': (a: number, b: number) => a > b,
  '<': (a: number, b: number) => a < b,
  '>=': (a: number, b: number) => a >= b,
  '<=': (a: number, b: number) => a <= b,
  '=': (a: number, b: number) => a === b,
};

/** Whether one condition of an authored feedback rule holds. */
function holds(condition: Condition, { required, found, errors }: Stats): boolean {
  if (condition.type === 'all') return found === required && errors === 0;
  const actual = condition.variable === 'found' ? found : errors;
  return COMPARE[condition.operator](actual, condition.value);
}

/**
 * The feedback text to show: one overall sentence, then the notes for
 * `stats.notedIds`, joined by spaces.
 *
 * The overall sentence is the feedback of the first authored rule that holds.
 * If none holds, it is a summary of progress ("1 of 2 found, 1 incorrect"),
 * which `t` translates. If the key requires nothing, there is no summary.
 */
export function feedbackFor(
  { rules, feedback }: Activity, stats: Stats, t: (key: string, counts: Stats) => string,
): string {
  const rule = rules.find(({ conditions }) => conditions.every(condition => holds(condition, stats)));
  const progressKey = stats.errors > 0 ? 'foundOfRequiredWithErrors' : 'foundOfRequired';
  const progress = stats.required === 0 ? '' : t(progressKey, stats);
  const notes = feedback.filter(({ ids }) => ids.some(id => stats.notedIds.includes(id)));
  return [rule ? rule.feedback : progress, ...notes.map(entry => entry.text)]
    .filter(Boolean)
    .join(' ');
}
