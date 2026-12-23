// packages/shared/components/blocks/language-arts/TextSelection/TextSelectionGrader.ts
//
// Grades a TextSelectionInput (child or target=) against the answer key
// authored in its passage. Scoring is in grading.ts.

import { z } from 'zod';
import * as blocks from '@/lib/blocks';
import * as parsers from '@/lib/content/parsers';
import { correctness } from '@/lib/grading/correctness';
import type { RawGraderResult } from '@/lib/grading/model';
import * as state from '@/lib/state';
import type { RuntimeProps } from '@/lib/types';
import { feedback, score, SCORING, stats, type Scoring } from './grading';
import { decode } from './marks';
import { selectionsSchema } from './TextSelectionInput';
import type { Activity } from './types';

export const fields = state.fields(state.graderFields());

export function gradeSelections(
  activity: Activity, selections: unknown, scoring: Scoring, penalty: number,
): RawGraderResult {
  const s = stats(activity.passage, decode(activity.passage, selections));
  if (s.selected === 0) return { correct: correctness.unsubmitted, message: '' };

  const message = feedback(activity, s);
  const points = score(s, scoring, penalty);
  // Nothing to grade. The enum has no value for that: `submitted` would lock
  // the input until a grade arrives, and `correct` would claim a judgement.
  if (points === null) return { correct: correctness.unsubmitted, message };

  const correct = points === 1 ? correctness.correct
    : points > 0 ? correctness.partiallyCorrect
    : correctness.incorrect;
  return { correct, score: points, message };
}

// Defaults are here, not in the schema, as SimpleTextSelection generates graders without them.
function gradeTextSelection(props: RuntimeProps, { input, inputApi }): RawGraderResult {
  const { scoring = 'rightMinusWrong', penalty = 1 } = props;
  if (!inputApi.getActivity) {
    return { correct: correctness.invalid, message: 'TextSelectionGrader can only grade a TextSelectionInput.' };
  }
  return gradeSelections(inputApi.getActivity(), input, scoring, penalty);
}

const TextSelectionGrader = blocks.core({
  ...parsers.blocks.allowHTML(),
  ...blocks.grader({ grader: gradeTextSelection }),
  name: 'TextSelectionGrader',
  description: 'Grades a text selection against the answer key marked in the passage',
  category: 'grading',
  componentLoader: () => import('@/components/blocks/grading/_GraderShell').then(m => m.default),
  fields,
  inputSchema: selectionsSchema,
  // The input marks the answer in the passage itself.
  answerDisplayMode: 'custom',
  attributes: z.object({
    scoring: z.enum(SCORING).optional()
      .describe('rightMinusWrong (default): (right − wrong) / required; exact: all or nothing; weighted: each wrong choice costs penalty / required'),
    penalty: z.coerce.number().finite().min(0).optional()
      .describe('With scoring="weighted", what a wrong choice costs, relative to a right one. Default 1'),
  }).strict(),
});

export default TextSelectionGrader;
