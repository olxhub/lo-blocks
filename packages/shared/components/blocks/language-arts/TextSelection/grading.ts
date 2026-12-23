// packages/shared/components/blocks/language-arts/TextSelection/grading.ts
//
// Prototype scoring, to be revisited once usage shows what is wanted. Score
// and feedback both come from one Stats, so they cannot contradict each other.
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

export const SCORING = ['rightMinusWrong', 'exact', 'weighted'] as const;
export type Scoring = typeof SCORING[number];

/** `required` and `found` count runs of the key; `selected` and `errors` count choices. */
export interface Stats {
  selected: number;
  required: number;
  /** Required runs selected in full, in their category if they have one. */
  found: number;
  /** Wrong choices selected; one error each, in however many categories. */
  errors: number;
  /**
   * IDs of the runs whose note is shown: a required run when found, any other
   * when any part is selected.
   */
  notedIds: string[];
}

export function computeStats(passage: Passage, marks: Marks): Stats {
  const required = passage.key.filter(run => run.role === 'required');
  const isFound = (run: KeyRun) =>
    choicesOf(passage, run).every(choiceIndex => isSelected(marks, choiceIndex, run.category));
  // Neutral and decoy choices are wrong; optional ones are not. A required
  // choice is wrong if it is also selected in a category other than its own.
  const isWrong = (choiceIndex: ChoiceIndex) => {
    const choice = passage.choices[choiceIndex];
    if (choice.role !== 'required') return choice.role !== 'optional';
    const wanted = requiredCategoryOf(passage, choice);
    return wanted !== undefined && passage.categories.some(category =>
      category !== wanted && isSelected(marks, choiceIndex, category));
  };
  const wrong = choiceIndices(passage.choices).filter(choiceIndex =>
    isSelected(marks, choiceIndex) && isWrong(choiceIndex));
  // A note on a required phrase usually affirms it, so it must not appear for
  // half the phrase.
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

/** Indices of the choices that share a piece with `run`. */
const choicesOf = ({ choices }: Passage, run: Run) =>
  choiceIndices(choices).filter(choiceIndex => meet(choices[choiceIndex], run));

/** Undefined if any would do. passage.checkChoices() allows a choice only one. */
const requiredCategoryOf = ({ key }: Passage, choice: Run) =>
  key.find(run => run.role === 'required' && run.category && meet(run, choice))?.category;

/**
 * The correct answer, to show and not to store: every required choice, in the
 * category that the key requires. Where it requires none that is NO_CATEGORY,
 * even if categories are declared: any other would tell the learner that it
 * matters, and join the choice to a neighbour for which it does.
 */
export function correctMarks(passage: Passage): Marks {
  const required = passage.choices.filter(choice => choice.role === 'required');
  return toMarks(passage, required.map(choice => ({
    run: choice,
    category: requiredCategoryOf(passage, choice) ?? NO_CATEGORY,
  })));
}

export interface AnswerRange extends SelectedRange {
  role: Exclude<Choice['role'], 'neutral'>;
}

/**
 * What a shown answer marks, in passage order: the correct answer, then what
 * the key forgives (optional) and what it tempts with (decoy). By choices, as
 * the learner selects them; the ranges are disjoint.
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
 * A fraction from 0 to 1, or null if nothing is required. `rightMinusWrong` is
 * `weighted` with a penalty of 1.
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

function holds(condition: Condition, { required, found, errors }: Stats): boolean {
  if (condition.type === 'all') return found === required && errors === 0;
  const actual = condition.variable === 'found' ? found : errors;
  return COMPARE[condition.operator](actual, condition.value);
}

/**
 * The feedback of the first rule that holds, then the note of each ID in `notedIds`,
 * joined by spaces. If no rule holds and something is required, a summary of
 * progress stands in for it: `t` translates its i18n key.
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
