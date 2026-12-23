// packages/shared/components/blocks/language-arts/TextSelection/TextSelectionInput.ts
//
// Collects a selection of words, sentences or paragraphs from a passage.
// Useful alone (ungraded) or under a TextSelectionGrader.

import { z } from 'zod';
import { core, input } from '@/lib/blocks';
import { z_olx_boolean } from '@/lib/blocks/attributeSchemas';
import { childParser } from '@/lib/content/parsers';
import * as state from '@/lib/state';
import type { RuntimeProps } from '@/lib/types';
import { loadPassage, passageAttributes, type PassageKids } from './authoring';
import { selectedSegments } from './selection';

/** Atomic token indices, ascending and unique. */
export const fields = state.fields(['selections']);

// One array for every unanswered read, so that subscribers do not re-render.
const NOTHING: number[] = [];

const passageParser = childParser(loadPassage);
passageParser.staticKids = () => [];
passageParser.childMode = 'text';

const TextSelectionInput = core({
  ...passageParser(),
  ...input({ valueSchema: z.array(z.number()) }),
  name: 'TextSelectionInput',
  description: 'Select words, sentences or paragraphs in a passage',
  grammars: ['textSelectionpeg'],
  fields,
  selectors: {
    value: (reduxState, props: RuntimeProps) =>
      state.fieldSelector(reduxState, props, fields.selections, { fallback: NOTHING }),
    selectedSegments: {
      deps: (reduxState, props: RuntimeProps) => [
        props.kids,
        state.fieldSelector(reduxState, props, fields.selections, { fallback: NOTHING }),
      ],
      compute: (kids: PassageKids, selection: number[]) => selectedSegments(kids.parsed, selection),
    },
  },
  locals: {
    getModel: (props: RuntimeProps) => (props.kids as unknown as PassageKids).parsed,
  },
  attributes: z.object({
    ...passageAttributes,
    readonly: z_olx_boolean.optional().describe('Show the selection without letting the learner change it'),
  }).strict(),
});

export default TextSelectionInput;
