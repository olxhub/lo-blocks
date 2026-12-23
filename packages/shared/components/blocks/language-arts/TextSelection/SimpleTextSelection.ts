// packages/shared/components/blocks/language-arts/TextSelection/SimpleTextSelection.ts
//
// Terse form. Expands to CapaProblem > TextSelectionGrader > TextSelectionInput,
// with ids {id}_problem, {id}_grader and {id}_input. Learner state is stored
// under those ids, so they must not change.

import { z } from 'zod';
import { dev } from '@/lib/blocks';
import { problemAttributes } from '@/lib/blocks/attributeSchemas';
import { blockReference, childParser, directKidDefinitionKeys } from '@/lib/content/parsers';
import { problemGradeMode } from '@/lib/grading';
import * as state from '@/lib/state';
import { asDefinitionRef, joinDefinitionRef, parseLeafId, splitNs } from '@/lib/types/id-grammar';
import { loadPassage, passageAttributes } from './authoring';

const PROBLEM = parseLeafId('problem');
const GRADER = parseLeafId('grader');
const INPUT = parseLeafId('input');

/** Problem attributes for each mode; authored attributes override them. */
const MODES = {
  immediate: { grade: 'immediate' },
  graded: { grade: 'submit' },
  selfcheck: { grade: 'submit', showAnswer: 'always' },
} as const;

/**
 * Passed on to the generated input. Not `src`: the passage is loaded here and
 * handed over as kids. Not `target`: see NO_TARGET.
 */
const INPUT_ATTRIBUTES = ['pick', 'categories', 'readonly'];

// The text of another block has no answer key, so the generated grader could
// never score it. In the schema, and not left to strict(), for the message.
const NO_TARGET = z.string().optional().refine(
  target => target === undefined,
  'SimpleTextSelection grades against the key in its own passage, and the text of another ' +
  'block has none. To select from another block\'s text, use <TextSelectionInput target="…">.',
);

/** Attributes for the generated problem. The rest (when, class, …) stay on this block. */
const problemSchema = {
  ...problemAttributes.omit({ grade: true }).shape,
  submitLabel: z.string().optional().describe('Override the check/submit button label'),
};

const expandingParser = childParser(async function expandTextSelection(ctx: any) {
  const { attributes, definitionKey, storeEntry } = ctx;
  const { ns, path } = splitNs(definitionKey);
  const parent = asDefinitionRef(path);
  const [problem, grader, input] = [PROBLEM, GRADER, INPUT]
    .map(leaf => joinDefinitionRef(parent, leaf));

  const kids = await loadPassage(ctx);
  const authored = (names: string[]) => Object.fromEntries(
    names.filter(name => attributes[name] !== undefined).map(name => [name, attributes[name]]));
  const problemValues = {
    id: problem,
    ...MODES[attributes.mode],
    ...authored(['title', ...Object.keys(problemSchema)]),
  };

  storeEntry(input, {
    id: input,
    tag: 'TextSelectionInput',
    attributes: { id: input, ...authored(INPUT_ATTRIBUTES) },
    kids,
  });
  storeEntry(grader, {
    id: grader,
    tag: 'TextSelectionGrader',
    attributes: { id: grader, target: input, gradeMode: problemGradeMode(problemValues) },
    kids: [blockReference(input, ns)],
  });
  storeEntry(problem, {
    id: problem,
    tag: 'CapaProblem',
    attributes: problemValues,
    kids: [blockReference(grader, ns)],
  });
  return [blockReference(problem, ns)];
});
// So that the generated problem is served along with this block.
expandingParser.staticKids = directKidDefinitionKeys;
expandingParser.childMode = 'text';

const SimpleTextSelection = dev({
  ...expandingParser(),
  name: 'SimpleTextSelection',
  description: 'Text selection problem in a terse format - expands to CapaProblem+TextSelectionGrader+TextSelectionInput',
  grammars: ['textSelectionpeg'],
  // Renders only the generated problem.
  componentLoader: () => import('@/components/blocks/layout/_Noop').then(m => m.default),
  fields: state.fields([]),
  attributes: z.object({
    ...passageAttributes,
    target: NO_TARGET,
    ...problemSchema,
    mode: z.enum(['immediate', 'graded', 'selfcheck']).default('immediate')
      .describe('immediate: graded as the learner selects; graded: on Check; ' +
        'selfcheck: as graded, with the answer always available'),
  }).strict(),
});

export default SimpleTextSelection;
