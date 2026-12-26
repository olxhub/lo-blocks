// packages/shared/components/blocks/language-arts/TextSelection/SimpleTextSelection.ts
//
// The OLX block definition of SimpleTextSelection, a shorthand that lets an
// author write a complete graded problem as one tag. When course content
// loads, the lo-blocks platform replaces each <SimpleTextSelection>, such as
//
//   <SimpleTextSelection id="verbs" mode="graded">...</SimpleTextSelection>
//
// with the three blocks that an author would otherwise write out:
//
//   <CapaProblem id="verbs_problem">
//     <TextSelectionGrader id="verbs_grader">
//       <TextSelectionInput id="verbs_input">...</TextSelectionInput>
//     </TextSelectionGrader>
//   </CapaProblem>
//
// SimpleTextSelection has no React component and stores no learner state.
// Learner state is stored under the OLX IDs of those three generated blocks,
// so the way those OLX IDs are formed must not change.

import { z } from 'zod';
import { dev } from '@/lib/blocks';
import { problemAttributes } from '@/lib/blocks/attributeSchemas';
import { blockReference, childParser, directKidDefinitionKeys } from '@/lib/content/parsers';
import { problemGradeMode } from '@/lib/grading';
import * as state from '@/lib/state';
import { asDefinitionRef, joinDefinitionRef, parseLeafId, splitNs } from '@/lib/types/id-grammar';
import { loadPassage, passageAttributes } from './authoring';

// The endings of the three generated OLX IDs.
const PROBLEM = parseLeafId('problem');
const GRADER = parseLeafId('grader');
const INPUT = parseLeafId('input');

/**
 * What each value of mode= sets on the generated problem. An attribute the
 * author writes on this block overrides it.
 */
const MODES = {
  immediate: { grade: 'immediate' },
  graded: { grade: 'submit' },
  selfcheck: { grade: 'submit', showAnswer: 'always' },
} as const;

/**
 * The attributes copied to the generated input. `src` is not one: this block
 * loads the AuthoredSource itself and gives the input the result. Nor is `target`:
 * see NO_TARGET.
 */
const INPUT_ATTRIBUTES = ['pick', 'categories', 'readonly'];

// target= is refused. Another block's text has no answer key, so the
// generated grader could never score it. The schema's strict() would reject
// the attribute anyway; it is declared here to give a message that says why.
const NO_TARGET = z.string().optional().refine(
  target => target === undefined,
  'SimpleTextSelection grades against the key in its own passage, and the text of another ' +
  'block has none. To select from another block\'s text, use <TextSelectionInput target="…">.',
);

/**
 * The attributes copied to the generated problem. Any others the platform
 * accepts on every block (when, class, …) stay on this block.
 */
const problemSchema = {
  ...problemAttributes.omit({ grade: true }).shape,
  submitLabel: z.string().optional().describe('Override the check/submit button label'),
};

// Runs at content load. Stores the three generated blocks, innermost first,
// and returns a reference to the problem as this block's only kid.
const expandingParser = childParser(async function expandTextSelection(ctx: any) {
  const { attributes, definitionKey, storeEntry } = ctx;
  const { ns, path } = splitNs(definitionKey);
  const parent = asDefinitionRef(path);
  const [problem, grader, input] = [PROBLEM, GRADER, INPUT]
    .map(leaf => joinDefinitionRef(parent, leaf));

  const kids = await loadPassage(ctx);
  // Of the attributes named, those the author wrote.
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
// Tells the platform to load the generated problem along with this block.
expandingParser.staticKids = directKidDefinitionKeys;
expandingParser.childMode = 'text';

const SimpleTextSelection = dev({
  ...expandingParser(),
  name: 'SimpleTextSelection',
  description: 'Text selection problem in a terse format - expands to CapaProblem+TextSelectionGrader+TextSelectionInput',
  grammars: ['textSelectionpeg'],
  // This block draws nothing of its own; its one kid, the problem, is drawn.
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
