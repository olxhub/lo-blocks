// packages/shared/components/blocks/language-arts/TextSelection/grading.ts
//
// Prototype scoring, to be revisited once usage shows what is wanted.
//
// Score and feedback both come from one Stats, so that what the learner reads
// cannot contradict how they were graded.
//
// Later, as other graders: every choice needs one label; evidence that counts
// only if another answer is right; distance from a target range.

import { count, isSelected, type Marks } from './marks';
import type { Activity, Condition, KeyRun, Passage, Run } from './types';

export const SCORING = ['rightMinusWrong', 'exact', 'weighted'] as const;
export type Scoring = typeof SCORING[number];

export interface Stats {
  /** Selected choices. */
  selected: number;
  /** Required runs. */
  total: number;
  /** Required runs selected in full, in their category if they have one. */
  found: number;
  /** Wrong choices selected. Each counts once, so more wrong text never helps. */
  errors: number;
  /** IDs of the runs of which any part is selected. */
  touchedIds: string[];
}

export function stats(passage: Passage, marks: Marks): Stats {
  const required = passage.key.filter(run => run.role === 'required');
  const isFound = (run: KeyRun) =>
    choicesOf(passage, run).every(choice => isSelected(marks, choice, run.category));
  const isWrong = (choice: number) => {
    const { role } = passage.choices[choice];
    if (role !== 'required') return role !== 'optional';
    // Validation allows a choice only one required category.
    const wanted = required.find(run => run.category && meet(run, passage.choices[choice]))?.category;
    return wanted !== undefined && passage.categories.some(category =>
      category !== wanted && isSelected(marks, choice, category));
  };
  return {
    selected: count(marks),
    total: required.length,
    found: required.filter(isFound).length,
    errors: passage.choices.filter((_, choice) => isSelected(marks, choice) && isWrong(choice)).length,
    touchedIds: passage.key.flatMap(run =>
      (run.id && choicesOf(passage, run).some(choice => isSelected(marks, choice)) ? [run.id] : [])),
  };
}

const meet = (a: Run, b: Run) => a.first <= b.last && b.first <= a.last;

const choicesOf = ({ choices }: Passage, run: Run) =>
  choices.flatMap((choice, i) => (meet(choice, run) ? [i] : []));

/** Between 0 and 1. Null: nothing is required, so there is nothing to grade. */
export function score({ total, found, errors }: Stats, scoring: Scoring, penalty: number): number | null {
  if (total === 0) return null;
  switch (scoring) {
    case 'rightMinusWrong': return Math.max(found - errors, 0) / total;
    case 'exact': return found === total && errors === 0 ? 1 : 0;
    case 'weighted': return Math.max(0, (found - penalty * errors) / total);
  }
}

const COMPARE = {
  '>': (a: number, b: number) => a > b,
  '<': (a: number, b: number) => a < b,
  '>=': (a: number, b: number) => a >= b,
  '<=': (a: number, b: number) => a <= b,
  '=': (a: number, b: number) => a === b,
};

function holds(condition: Condition, { total, found, errors }: Stats): boolean {
  if (condition.type === 'all') return found === total && errors === 0;
  return COMPARE[condition.operator](condition.variable === 'found' ? found : errors, condition.value);
}

/** The first scoring rule that holds, then feedback for each ID touched. */
export function feedback({ rules, feedback: byId }: Activity, s: Stats): string {
  const rule = rules.find(({ conditions }) => conditions.every(condition => holds(condition, s)));
  const touched = byId.filter(({ ids }) => ids.some(id => s.touchedIds.includes(id)));
  return [rule?.feedback, ...touched.map(entry => entry.text)].filter(Boolean).join(' ');
}
