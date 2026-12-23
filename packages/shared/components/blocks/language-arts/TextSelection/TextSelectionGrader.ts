// packages/shared/components/blocks/language-arts/TextSelection/TextSelectionGrader.ts
//
// Grades a TextSelectionInput (child or target=) against the answer key
// authored in its passage. Scoring is in grading.ts.

import { z } from 'zod';
import * as blocks from '@/lib/blocks';
import * as parsers from '@/lib/content/parsers';
import { correctness } from '@/lib/grading/correctness';
import * as state from '@/lib/state';
import { gradeSelection } from './grading';

export const fields = state.fields(state.graderFields());

function gradeTextSelection(_props, { input, inputApi }) {
  if (!inputApi.getModel) {
    return { correct: correctness.invalid, message: 'TextSelectionGrader can only grade a TextSelectionInput.' };
  }
  return gradeSelection(inputApi.getModel(), input);
}

const TextSelectionGrader = blocks.core({
  ...parsers.blocks.allowHTML(),
  ...blocks.grader({ grader: gradeTextSelection }),
  name: 'TextSelectionGrader',
  description: 'Grades a text selection against the segments marked in the passage',
  category: 'grading',
  componentLoader: () => import('@/components/blocks/grading/_GraderShell').then(m => m.default),
  fields,
  inputSchema: z.array(z.number()),
  // The input marks the answer in the passage itself.
  answerDisplayMode: 'custom',
  attributes: z.object({}).strict(),
});

export default TextSelectionGrader;
