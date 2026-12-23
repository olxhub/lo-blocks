// packages/shared/components/blocks/language-arts/TextSelection/TextSelectionCountGrader.ts
//
// Checks how many choices are selected in a TextSelectionInput, whatever they
// are. A wrong number is an answer of the wrong shape, so it is `invalid`,
// never `incorrect`.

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

export function gradeCount(selected: number, min = 1, max = Infinity): RawGraderResult {
  // As in TextSelectionGrader, a blank answer is not yet an answer.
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

function gradeFromInput({ min, max }: RuntimeProps, { input, inputApi }): RawGraderResult {
  if (!inputApi.getActivity) {
    return {
      correct: correctness.invalid,
      message: 'TextSelectionCountGrader can only grade a TextSelectionInput.',
    };
  }
  return gradeCount(countSelected(decode(inputApi.getActivity().passage, input)), min, max);
}

// At least 1: selecting nothing is unsubmitted, so a limit of 0 could never be met.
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
