// packages/shared/components/blocks/language-arts/TextSelection/grading.ts
//
// PROVISIONAL scoring. The model has never been designed properly; it lives
// here alone so that it can be replaced without touching the blocks.
//
// Correctness, score and feedback all come from one SelectionStats, so that
// what the learner reads cannot contradict how they were graded.

import { correctness } from '@/lib/grading/correctness';
import type { RawGraderResult } from '@/lib/grading/model';
import { canonicalizeSelection, unitTokens } from './selection';
import type { Condition, TextSelectionModel } from './types';

export interface SelectionStats {
  empty: boolean;
  /** Required segments. */
  total: number;
  /** Required segments selected in full. A partly selected one is not an error either. */
  found: number;
  /** Decoys touched, plus runs of adjacent wrong units: a wrong phrase is one mistake. */
  errors: number;
  /** Labels of the segments touched. */
  labels: Set<string>;
}

export function selectionStats(model: TextSelectionModel, selection: readonly number[]): SelectionStats {
  const selected = new Set(canonicalizeSelection(model, selection));
  const isSelected = (token: number) => selected.has(token);
  const inSegment = new Set(model.segments.flatMap(segment => segment.tokens));

  const required = model.segments.filter(segment => segment.role === 'required');
  const touched = model.segments.filter(segment => segment.tokens.some(isSelected));

  let wrongRuns = 0;
  let inRun = false;
  for (let unit = 0; unit < model.units.length; unit++) {
    const tokens = unitTokens(model, unit);
    const wrong = tokens.some(isSelected) && !tokens.some(token => inSegment.has(token));
    if (wrong && !inRun) wrongRuns++;
    inRun = wrong;
  }

  return {
    empty: selected.size === 0,
    total: required.length,
    found: required.filter(segment => segment.tokens.every(isSelected)).length,
    errors: touched.filter(segment => segment.role === 'decoy').length + wrongRuns,
    labels: new Set(touched.flatMap(segment => segment.label ?? [])),
  };
}

const COMPARE = {
  '>': (a: number, b: number) => a > b,
  '<': (a: number, b: number) => a < b,
  '>=': (a: number, b: number) => a >= b,
  '<=': (a: number, b: number) => a <= b,
  '=': (a: number, b: number) => a === b,
};

function holds(condition: Condition, { total, found, errors }: SelectionStats): boolean {
  if (condition.type === 'all') return found === total && errors === 0;
  // `incorrect` is a synonym of `errors`.
  const actual = condition.variable === 'found' ? found : errors;
  return COMPARE[condition.operator](actual, condition.value);
}

/** The first scoring rule that matches, then feedback for each label touched. */
function feedback(model: TextSelectionModel, stats: SelectionStats): string {
  const rule = model.scoring.find(({ conditions }) => conditions.every(c => holds(c, stats)));
  const targeted = model.targetedFeedback.filter(({ labels }) => labels.some(label => stats.labels.has(label)));
  return [rule, ...targeted].map(entry => entry?.feedback).filter(Boolean).join(' ');
}

export function gradeSelection(model: TextSelectionModel, selection: readonly number[]): RawGraderResult {
  const stats = selectionStats(model, selection);
  if (stats.empty) return { correct: correctness.unsubmitted, message: '' };

  const message = feedback(model, stats);
  // No answer key: nothing to judge. The enum has no "ungraded", and
  // `submitted` would lock the input awaiting a grade that never comes.
  if (stats.total === 0) return { correct: correctness.unsubmitted, message };

  const score = Math.min(1, Math.max(0, (stats.found - stats.errors) / stats.total));
  const correct = score === 1 ? correctness.correct
    : score > 0 ? correctness.partiallyCorrect
    : correctness.incorrect;
  return { correct, score, message };
}
