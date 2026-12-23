// packages/shared/components/blocks/language-arts/TextSelection/grading.ts
//
// Compares the learner's answer with the key. The graders
// (TextSelectionGrader.ts, SimpleTextSelection.ts) and the renderer call these
// functions; none of them compares anything itself.
//
//   passage, marks  --computeStats()-->  Stats  --scoreOf()------>  score
//                                               --feedbackFor()-->  feedback
//
// Score and feedback are both computed from one Stats, so they cannot
// contradict each other.
//
// Example. In the passage
//
//   [Feedback] helps [learners] when it is ~~frequent~~ and {really} timely.
//
// two runs are required, "frequent" is a decoy, and "really" is optional. A
// learner who selects "Feedback", "frequent" and "really" has
//
//   selected 3   required 2   found 1   errors 1
//
// "really" costs nothing, and would earn nothing either.
//
// The scoring rules are a prototype, to be revisited once usage shows what
// instructors want.
//
// TODO(later), each as another grader:
//   - every choice has to be given a category;
//   - a selection that counts only if another one is right, as evidence for a claim;
//   - credit by how near the selection is to a target range.

import {
  countSelected, isSelected, selectedRanges, toMarks, type Marks, type SelectedRange,
} from './marks';
import { choiceIndices } from './indices';
import { meet } from './ranges';
import {
  NO_CATEGORY, type Activity, type Choice, type ChoiceIndex, type Condition, type KeyRun,
  type Passage, type Run,
} from './types';

/** The values of the grader's scoring= attribute. See scoreOf(). */
export const SCORING = ['rightMinusWrong', 'exact', 'weighted'] as const;
export type Scoring = typeof SCORING[number];

/**
 * The counts that score and feedback are computed from.
 *
 * The units differ on purpose. `required` and `found` count runs of the key,
 * because the author bracketed runs: a three-word phrase is one thing to
 * find. `selected` and `errors` count choices, because that is what the
 * learner clicks.
 */
export interface Stats {
  /** Choices the learner has selected. */
  selected: number;
  /** Required runs in the key. */
  required: number;
  /** Required runs selected in full, in their category if they have one. */
  found: number;
  /**
   * Selected choices that are wrong: neutral or decoy text, or required text
   * put in the wrong category. One error per choice, however many categories
   * it is in. Optional text is never an error.
   */
  errors: number;
  /**
   * IDs of the key runs whose authored note should be shown. A required run's
   * note shows once the whole run is found; an optional or decoy run's note
   * shows as soon as any part of it is selected.
   */
  notedIds: string[];
}

export function computeStats(passage: Passage, marks: Marks): Stats {
  const required = passage.key.filter(run => run.role === 'required');
  const isFound = (run: KeyRun) =>
    choicesOf(passage, run).every(choiceIndex => isSelected(marks, choiceIndex, run.category));
  // Neutral and decoy choices are wrong; optional ones are not. A required
  // choice is wrong only if the key wants a category for it and the learner
  // has put it in a different one.
  const isWrong = (choiceIndex: ChoiceIndex) => {
    const choice = passage.choices[choiceIndex];
    if (choice.role !== 'required') return choice.role !== 'optional';
    const wanted = requiredCategoryOf(passage, choice);
    return wanted !== undefined && passage.categories.some(category =>
      category !== wanted && isSelected(marks, choiceIndex, category));
  };
  const wrong = choiceIndices(passage.choices).filter(choiceIndex =>
    isSelected(marks, choiceIndex) && isWrong(choiceIndex));
  // A note on a required phrase usually says "yes, because...", so it waits
  // until the whole phrase is found.
  const isNoted = (run: KeyRun) => (run.role === 'required'
    ? isFound(run)
    : choicesOf(passage, run).some(choiceIndex => isSelected(marks, choiceIndex)));
  return {
    selected: countSelected(marks),
    required: required.length,
    found: required.filter(isFound).length,
    errors: wrong.length,
    notedIds: passage.key.flatMap(run => (run.id && isNoted(run) ? [run.id] : [])),
  };
}

/** The choices that share a piece with `run`. */
const choicesOf = ({ choices }: Passage, run: Run) =>
  choiceIndices(choices).filter(choiceIndex => meet(choices[choiceIndex], run));

/**
 * The category the key requires for a choice. Undefined if any category
 * would do. There is at most one: validation.checkChoices() refuses a choice
 * that is required in two.
 */
const requiredCategoryOf = ({ key }: Passage, choice: Run) =>
  key.find(run => run.role === 'required' && run.category && meet(run, choice))?.category;

/**
 * The correct answer as marks: every required choice, in the category the key
 * requires for it. Used to show the answer, never stored.
 *
 * Where the key requires no particular category, the mark has NO_CATEGORY,
 * even in a passage that declares categories. Picking one would tell the
 * learner that the category matters there, and would merge the choice into a
 * neighbouring run where it does.
 */
export function correctMarks(passage: Passage): Marks {
  const required = passage.choices.filter(choice => choice.role === 'required');
  return toMarks(passage, required.map(choice => ({
    run: choice,
    category: requiredCategoryOf(passage, choice) ?? NO_CATEGORY,
  })));
}

/** A range to mark when the answer is shown, and what the key says about it. */
export interface AnswerRange extends SelectedRange {
  role: Exclude<Choice['role'], 'neutral'>;
}

/**
 * Everything to mark when the answer is shown, in passage order: required
 * text (the correct answer), optional text (allowed, not needed) and decoys
 * (tempting, wrong). The ranges follow choices, as selections do, and do not
 * overlap.
 */
export function answerRanges(passage: Passage): AnswerRange[] {
  const withRole = (role: AnswerRange['role'], marks: Marks) =>
    selectedRanges(passage, marks).map(range => ({ ...range, role }));
  const choicesOfRole = (role: Choice['role']) => {
    const choices = passage.choices.filter(choice => choice.role === role);
    return toMarks(passage, choices.map(run => ({ run, category: NO_CATEGORY })));
  };
  return [
    ...withRole('required', correctMarks(passage)),
    ...withRole('optional', choicesOfRole('optional')),
    ...withRole('decoy', choicesOfRole('decoy')),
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
