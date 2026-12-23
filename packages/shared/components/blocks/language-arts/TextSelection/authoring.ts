// packages/shared/components/blocks/language-arts/TextSelection/authoring.ts
//
// OLX element -> model, at content load. TextSelectionInput and
// SimpleTextSelection share this; the result is stored as the input's kids, so
// the renderer and the grader read one parse.

import { z } from 'zod';
import { src } from '@/lib/blocks/attributeSchemas';
import { extractTextFromXmlNodes, loadExternalSource } from '@/lib/content/parsers';
import type { OLXLoadingError } from '@/lib/types/errors';
import { parseTextSelection } from './model';
import type { Diagnostic, SelectionUnit, TextSelectionModel } from './types';

const removed = z.never({
  invalid_type_error: 'no longer exists. Use unit="sentence", and mark sentence boundaries with "§" (it is never displayed).',
}).optional().describe('Removed: use unit="sentence"');

export const passageAttributes = {
  ...src,
  unit: z.enum(['word', 'sentence', 'paragraph']).default('word')
    .describe('What one click selects: a word, a sentence (ends at § or a line break), or a paragraph'),
  separatorRegexp: removed,
  separatorHidden: removed,
};

/** What a TextSelectionInput entry holds as `kids`. */
export interface PassageKids {
  type: 'parsed';
  parsed: TextSelectionModel;
}

function describe({ message, source: at }: Diagnostic, source: string): string {
  const lineStart = source.lastIndexOf('\n', at.start - 1) + 1;
  const line = source.slice(lineStart).split(/\r?\n/, 1)[0];
  const number = source.slice(0, lineStart).split('\n').length;
  // Paragraphs are often one long line, so show the text around the problem.
  const from = Math.max(0, at.start - lineStart - 30);
  const excerpt = line.slice(from, from + 90);
  return `Line ${number}: ${message}\n    ${from > 0 ? '…' : ''}${excerpt}${from + 90 < line.length ? '…' : ''}`;
}

/**
 * Throws on an authoring error, which parseOLX turns into a visible ErrorNode;
 * warnings go to the load report and leave the block usable.
 */
export async function loadPassage(ctx: any): Promise<PassageKids> {
  const { definitionKey, tag, attributes, rawKids, provider, source: olxFile, parseDeps, errors } = ctx;
  const name = `<${tag} id="${definitionKey}">`;

  let source = extractTextFromXmlNodes(rawKids, { preserveWhitespace: true }) as string;
  if (attributes.src) {
    if (source.trim()) throw new Error(`${name} has both src= and a passage of its own. Use one or the other.`);
    const loaded = await loadExternalSource({ src: attributes.src, provider, source: olxFile, parseDeps });
    source = loaded.text;
    parseDeps.push(loaded.dep);
  }

  const { model, diagnostics } = parseTextSelection(source, { unit: attributes.unit as SelectionUnit });
  const report = `${name}\n${diagnostics.map(d => describe(d, source)).join('\n')}`;
  if (!model) throw new Error(report);
  if (diagnostics.length) {
    errors.push({
      type: 'parse_error',
      title: `Check the passage of ${name}`,
      message: report,
      location: { provenance: [olxFile, ...parseDeps] },
    } satisfies OLXLoadingError);
  }
  return { type: 'parsed', parsed: model };
}
