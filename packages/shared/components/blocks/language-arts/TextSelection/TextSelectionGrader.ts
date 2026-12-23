// packages/shared/components/blocks/language-arts/TextSelection/TextSelectionGrader.ts
//
// The block definition of TextSelectionGrader. It grades a TextSelectionInput
// (its child, or named by target=) against the key that the author bracketed
// in the passage: [required], {optional}, ~~decoy~~.
//
//   <TextSelectionGrader scoring="exact">
//     <TextSelectionInput>...</TextSelectionInput>
//   </TextSelectionGrader>
//
// The comparison and the scoring rules are in grading.ts. This file turns
// their result into the platform's correctness, score and message.

import i18n from 'i18next';
import { z } from 'zod';
import * as blocks from '@/lib/blocks';
import * as parsers from '@/lib/content/parsers';
import { correctness } from '@/lib/grading/correctness';
import { initBlockI18n } from '@/lib/i18n/blockI18n';
import type { RawGraderResult } from '@/lib/grading/model';
import * as state from '@/lib/state';
import type { RuntimeProps } from '@/lib/types';
import { computeStats, feedbackFor, scoreOf, SCORING, type Scoring } from './grading';
import { decode } from './marks';
import { selectionsSchema } from './TextSelectionInput';
import type { Activity } from './types';

export const fields = state.fields(state.graderFields());

/**
 * The grade for an answer. `selections` is the answer as stored or as the
 * input's value; `t` translates the keys of this block's i18n files.
 *
 * Nothing selected is `unsubmitted`, not `incorrect`: the learner has not
 * answered yet.
 */
export function gradeSelections(
  activity: Activity,
  selections: unknown,
  scoring: Scoring,
  penalty: number,
  t: Parameters<typeof feedbackFor>[2],
): RawGraderResult {
  const stats = computeStats(activity.passage, decode(activity.passage, selections));
  if (stats.selected === 0) return { correct: correctness.unsubmitted, message: '' };

  const message = feedbackFor(activity, stats, t);
  const fraction = scoreOf(stats, scoring, penalty);
  // HACK: the key requires nothing, so there is nothing to grade, and the
  // platform's correctness enum has no value for that. `unsubmitted` is the
  // least wrong: `submitted` would lock the input waiting for a grade that
  // never comes, and `correct` would claim a judgement that was not made.
  if (fraction === null) return { correct: correctness.unsubmitted, message };
  // END HACK

  const correct = fraction === 1 ? correctness.correct
    : fraction > 0 ? correctness.partiallyCorrect
    : correctness.incorrect;
  return { correct, score: fraction, message };
}

/**
 * The platform's grader function. `input` is the input's value (its
 * selections, in canonical form) and `inputApi` is the input's locals.
 *
 * The defaults for scoring= and penalty= are applied here and not in the
 * attribute schema, because the grader that SimpleTextSelection generates has
 * neither attribute.
 */
function gradeFromInput(props: RuntimeProps, { input, inputApi }): RawGraderResult {
  const { scoring = 'rightMinusWrong', penalty = 1 } = props;
  if (!inputApi.getActivity) {
    // TODO(later): translate this, and the messages of TextSelectionCountGrader.
    return {
      correct: correctness.invalid,
      message: 'TextSelectionGrader can only grade a TextSelectionInput.',
    };
  }
  initBlockI18n();
  // The message is stored with the grade, so it stays in the language the
  // learner was using when it was graded.
  const t = i18n.getFixedT(props.runtime.locale.code, 'blocks/TextSelectionGrader');
  const translate = (key: string, counts: object) => t(key, { ...counts });
  return gradeSelections(inputApi.getActivity(), input, scoring, penalty, translate);
}

const TextSelectionGrader = blocks.core({
  ...parsers.blocks.allowHTML(),
  ...blocks.grader({ grader: gradeFromInput }),
  name: 'TextSelectionGrader',
  description: 'Grades a text selection against the answer key marked in the passage',
  category: 'grading',
  componentLoader: () => import('@/components/blocks/grading/_GraderShell').then(m => m.default),
  fields,
  inputSchema: selectionsSchema,
  // The grader shows no answer of its own: the input marks the answer in the
  // passage.
  answerDisplayMode: 'custom',
  attributes: z.object({
    scoring: z.enum(SCORING).optional()
      .describe('rightMinusWrong (default): (right − wrong) / required; exact: all or nothing; ' +
        'weighted: each wrong choice costs penalty / required'),
    penalty: z.coerce.number().finite().min(0).optional()
      .describe('With scoring="weighted", what a wrong choice costs, relative to a right one. Default 1'),
  }).strict(),
});

export default TextSelectionGrader;
