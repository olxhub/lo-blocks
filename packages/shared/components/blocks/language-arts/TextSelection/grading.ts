// packages/shared/components/blocks/language-arts/TextSelection/grading.ts
//
// Compares one learner's answer with the answer key, and computes a score
// and feedback messages from that comparison. (Terms: model.ts.) The
// functions are pure and do not depend on the lo-blocks platform.
//
// Two files call these functions: TextSelectionGrader.ts, to grade, and
// _TextSelectionInput.tsx, to get the ranges of the correct answer when a
// grader reveals the correct answer (_SelectableText.tsx draws the ranges).
// Neither file compares an answer with the answer key itself.
//
//   passage, marks  --computeStats()-->  Stats  --scoreOf()------>  score
//                                               --feedbackFor()-->  feedback
//
// computeStats() counts how many required key spans the learner found and
// how many selected selectable spans are wrong. scoreOf() converts those
// counts into a score from 0 to 1, by the rule that the OLX attribute
// scoring= of TextSelectionGrader names. feedbackFor() returns the authored
// feedback messages whose conditions those counts meet.
//
// Score and feedback are both computed from one Stats, so they cannot
// contradict each other.
//
// Example. In the passage
//
//   [Feedback] helps [learners] when it is ~~frequent~~ and {really} timely.
//
// two key spans are required, "frequent" is a decoy, and "really" is optional. A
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
//   - every selectable span has to be given a category;
//   - a selection that counts only if another one is right, as evidence for a claim;
//   - credit by how near the selection is to a target range.

import {
  countSelected, isSelected, selectedRanges, toLearnerSelection, type LearnerSelection, type SelectedRange,
} from './selection';
import {
  meet, NO_CATEGORY, selectableSpanIndices, type Activity, type Condition, type KeySpan, type Passage,
  type SelectableSpanIndex, type SelectableSpan, type TokenSpan,
} from './model';

/** The values of the grader's scoring= attribute. See scoreOf(). */
export const SCORING = ['rightMinusWrong', 'exact', 'weighted'] as const;
export type Scoring = typeof SCORING[number];

/**
 * The counts that score and feedback are computed from.
 *
 * The units differ on purpose. `required` and `found` count key spans, because
 * the author bracketed key spans: a three-word phrase is one thing to find.
 * `selected` and `errors` count selectable spans, because that is what the
 * learner clicks.
 */
export interface Stats {
  /** Selectable spans the learner has selected. */
  selected: number;
  /** Required key spans. */
  required: number;
  /** Required key spans selected in full, in their category if they have one. */
  found: number;
  /**
   * Selected selectable spans that are wrong: neutral or decoy text, or
   * required text put in the wrong category. One error per selectable span,
   * however many categories it is in. Optional text is never an error.
   */
  errors: number;
  /**
   * IDs of the key spans whose authored note should be shown. A required key
   * span's note shows once the whole key span is found; an optional or decoy key
   * span's note shows as soon as any part of it is selected.
   */
  notedIds: string[];
}

export function computeStats(passage: Passage, selection: LearnerSelection): Stats {
  const required = passage.key.filter(keySpan => keySpan.role === 'required');
  const isFound = (keySpan: KeySpan) =>
    selectableSpansOf(passage, keySpan).every(selectableSpanIndex =>
      isSelected(selection, selectableSpanIndex, keySpan.category));
  // Neutral and decoy selectable spans are wrong; optional ones are not. A
  // required selectable span is wrong only if the key wants a category for it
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

/** The selectable spans that share a token with `tokenSpan`. */
const selectableSpansOf = ({ selectableSpans }: Passage, tokenSpan: TokenSpan) =>
  selectableSpanIndices(selectableSpans).filter(selectableSpanIndex =>
    meet(selectableSpans[selectableSpanIndex], tokenSpan));

/**
 * The category the key requires for a selectable span. Undefined if any
 * category would do. There is at most one: validation.checkSelectableSpans()
 * refuses a selectable span that is required in two.
 */
const requiredCategoryOf = ({ key }: Passage, selectable: TokenSpan) =>
  key.find(keySpan => keySpan.role === 'required' && keySpan.category && meet(keySpan, selectable))?.category;

/**
 * The correct answer as marks: every required selectable span, in the category
 * the key requires for it. Used to show the answer, never stored.
 *
 * Where the key requires no particular category, the mark has NO_CATEGORY,
 * even in a passage that declares categories. Picking one would tell the
 * learner that the category matters there, and would merge the selectable span
 * into a neighbouring token span where it does.
 */
export function correctSelection(passage: Passage): LearnerSelection {
  const required = passage.selectableSpans.filter(selectable => selectable.role === 'required');
  return toLearnerSelection(passage, required.map(selectable => ({
    tokenSpan: selectable,
    category: requiredCategoryOf(passage, selectable) ?? NO_CATEGORY,
  })));
}

/** A range to mark when the answer is shown, and what the key says about it. */
export interface AnswerRange extends SelectedRange {
  role: Exclude<SelectableSpan['role'], 'neutral'>;
}

/**
 * Everything to mark when the answer is shown, in passage order: required
 * text (the correct answer), optional text (allowed, not needed) and decoys
 * (tempting, wrong). The ranges follow selectable spans, as selections do, and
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
