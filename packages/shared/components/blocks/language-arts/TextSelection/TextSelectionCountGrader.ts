// packages/shared/components/blocks/language-arts/TextSelection/TextSelectionCountGrader.ts
//
// The block definition of TextSelectionCountGrader. It checks only how many
// selectable spans the learner selected in a TextSelectionInput, not which
// ones. It is for prompts with no right answer, such as "choose the two
// sentences you find most convincing".
//
//   <TextSelectionCountGrader min="2" max="2">
//     <TextSelectionInput pick="between-cuts">...</TextSelectionInput>
//   </TextSelectionCountGrader>
//
// A wrong number is `invalid`, never `incorrect`. The learner has not given a
// wrong answer; they have not yet given an answer of the shape asked for, and
// the message tells them how many to select.

import { z } from 'zod';
import * as blocks from '@/lib/blocks';
import * as parsers from '@/lib/content/parsers';
import { correctness } from '@/lib/grading/correctness';
import type { RawGraderResult } from '@/lib/grading/model';
import * as state from '@/lib/state';
import type { RuntimeProps } from '@/lib/types';
import { countSelected, decode } from './marks';
import { selectionsSchema } from './TextSelectionInput';

export const fields = state.fields(state.graderFields());

/** The grade for `selected` selectable spans, when from `min` to `max` are wanted. */
export function gradeCount(selected: number, min = 1, max = Infinity): RawGraderResult {
  // As in TextSelectionGrader: nothing selected is not yet an answer.
  if (selected === 0) return { correct: correctness.unsubmitted, message: '' };
  if (min <= selected && selected <= max) return { correct: correctness.correct, message: '' };
  const wanted = min === max ? `exactly ${min}`
    : selected < min ? `at least ${min}`
    : `at most ${max}`;
  return {
    correct: correctness.invalid,
    message: `Select ${wanted}. You have selected ${selected}.`,
  };
}

/** The platform's grader function. `input` is the input's value; `inputApi` its locals. */
function gradeFromInput({ min, max }: RuntimeProps, { input, inputApi }): RawGraderResult {
  if (!inputApi.getActivity) {
    return {
      correct: correctness.invalid,
      message: 'TextSelectionCountGrader can only grade a TextSelectionInput.',
    };
  }
  return gradeCount(countSelected(decode(inputApi.getActivity().passage, input)), min, max);
}

// A limit is at least 1. Selecting nothing is `unsubmitted` (see gradeCount),
// so a limit of 0 could never be met.
const limit = z.coerce.number().int().min(1).optional();

const TextSelectionCountGrader = blocks.core({
  ...parsers.blocks.allowHTML(),
  ...blocks.grader({ grader: gradeFromInput }),
  name: 'TextSelectionCountGrader',
  description: 'Checks how many choices the learner selected, whatever they are',
  category: 'grading',
  componentLoader: () => import('@/components/blocks/grading/_GraderShell').then(m => m.default),
  fields,
  inputSchema: selectionsSchema,
  answerDisplayMode: 'none',
  attributes: z.object({
    min: limit.describe('Fewest choices the learner may select'),
    max: limit.describe('Most choices the learner may select'),
  }).strict(),
  validateAttributes: ({ min, max }) =>
    (min > max ? [`min="${min}" is more than max="${max}".`] : undefined),
});

export default TextSelectionCountGrader;
