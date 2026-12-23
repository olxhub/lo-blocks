// packages/shared/components/blocks/language-arts/TextSelection/authoring.ts
//
// OLX element -> activity, at content load. TextSelectionInput and
// SimpleTextSelection share this. The activity is stored as the input's kids,
// so the renderer and the graders read one parse.
//
// With target= the passage is the text of another OLX block, which is known
// only at run time: activityOf() gives the activity in either case.

import { z } from 'zod';
import { src, z_olx_boolean, z_stateRef } from '@/lib/blocks/attributeSchemas';
import { extractTextFromXmlNodes, loadExternalSource } from '@/lib/content/parsers';
import type { RuntimeProps } from '@/lib/types';
import type { OLXLoadingError } from '@/lib/types/errors';
import { buildActivity, parse } from './passage';
import type { Activity, Diagnostic, PassageOptions } from './types';

// Attributes of an earlier format, refused by name so that old content fails
// with a pointer to the replacement. Delete once course content has been migrated.
const removed = z.never({
  invalid_type_error: 'no longer exists. Use pick="between-cuts", and cut the text with "§" (it is never displayed).',
}).optional().describe('Removed: use pick="between-cuts"');

const namesIn = (list?: string) => list?.split(',').map(name => name.trim()) ?? [];

/** The attributes that describe a passage. TextSelectionInput and SimpleTextSelection both have them. */
export const passageAttributes = {
  ...src,
  piece: z.enum(['word']).default('word').describe('The smallest thing that can be selected'),
  pick: z.enum(['piece', 'between-cuts', 'block', 'bracketed']).default('piece')
    .describe('What one click selects: a piece, a stretch between cuts (§ or a line break), a block such as a paragraph or list item, or only what the author bracketed'),
  categories: z.string().optional()
    .refine(list => namesIn(list).every(name => /^[\p{L}\p{M}\p{N}_-]+$/u.test(name)),
      'must be names of letters, digits, "-" and "_", separated by commas.')
    .refine(list => new Set(namesIn(list)).size === namesIn(list).length, 'must not repeat a name.')
    .describe('Comma-separated categories that the learner can assign. The first is active initially'),
  target: z_stateRef.optional().describe('ID of a block whose text is the passage, in place of src or inline text'),
  readonly: z_olx_boolean.optional().describe('Show the selection without letting the learner change it'),
  separatorRegexp: removed,
  separatorHidden: removed,
};

/**
 * What a TextSelectionInput entry holds as `kids`. `{ type: 'parsed', parsed }`
 * is the platform's shape for kids that are data and not blocks.
 */
export interface PassageKids {
  type: 'parsed';
  /** Null with target=. */
  parsed: Activity | null;
}

const optionsOf = ({ piece, pick, categories }: Record<string, any>): PassageOptions =>
  ({ piece, pick, categories: namesIn(categories) });

// Paragraphs are often one long line, so a message shows the text around the
// problem: this many UTF-16 units before it, and this many in all.
const EXCERPT_LEAD = 30;
const EXCERPT_LENGTH = 90;

function formatDiagnostic({ message, source: at }: Diagnostic, source: string): string {
  const lineStart = source.lastIndexOf('\n', at.start - 1) + 1;
  const line = source.slice(lineStart).split(/\r?\n/, 1)[0];
  const number = source.slice(0, lineStart).split('\n').length;
  const from = Math.max(0, at.start - lineStart - EXCERPT_LEAD);
  const excerpt = line.slice(from, from + EXCERPT_LENGTH);
  return `Line ${number}: ${message}\n    ${from > 0 ? '…' : ''}${excerpt}${from + EXCERPT_LENGTH < line.length ? '…' : ''}`;
}

/**
 * `ctx` is what the platform gives a child parser. Adds to its `parseDeps`
 * and `errors`.
 *
 * Throws on an authoring error, which parseOLX turns into a visible ErrorNode;
 * warnings go to the load report and leave the block usable.
 */
export async function loadPassage(ctx: any): Promise<PassageKids> {
  const { definitionKey, tag, attributes, rawKids, provider, source: olxFile, parseDeps, errors } = ctx;
  const name = `<${tag} id="${definitionKey}">`;

  let source = extractTextFromXmlNodes(rawKids, { preserveWhitespace: true }) as string;
  const origins = [attributes.src && 'src=', attributes.target && 'target=', source.trim() && 'a passage of its own'].filter(Boolean);
  if (origins.length > 1) throw new Error(`${name} has ${origins.join(' and ')}. Use only one.`);
  if (attributes.target) {
    if (attributes.pick === 'bracketed') {
      throw new Error(`${name} has target= and pick="bracketed", but another block's text has no brackets.`);
    }
    return { type: 'parsed', parsed: null };
  }
  if (attributes.src) {
    const loaded = await loadExternalSource({ src: attributes.src, provider, source: olxFile, parseDeps });
    source = loaded.text;
    parseDeps.push(loaded.dep);
  }

  const { tree, diagnostics: syntax } = parse(source);
  const { activity, diagnostics: model } = buildActivity(tree, optionsOf(attributes));
  const diagnostics = [...syntax, ...model];
  const report = `${name}\n${diagnostics.map(d => formatDiagnostic(d, source)).join('\n')}`;
  if (!activity || diagnostics.some(d => d.severity === 'error')) throw new Error(report);
  if (diagnostics.length) {
    errors.push({
      // The platform has no type for a warning.
      type: 'parse_error',
      title: `Check the passage of ${name}`,
      message: report,
      location: { provenance: [olxFile, ...parseDeps] },
    } satisfies OLXLoadingError);
  }
  return { type: 'parsed', parsed: activity };
}

// --- At run time ---

// Bounded, as a learner's text is a new passage at every keystroke.
const MEMO_SIZE = 20;
const activityByText = new Map<string, Activity>();

/** The same object for the same text, so that whatever is derived can be memoized on it. */
function activityOfText(text: string, options: PassageOptions): Activity {
  const id = JSON.stringify([text, options]);
  const known = activityByText.get(id);
  if (known) return known;
  // Never null: plain text has no key, and loadPassage refuses pick="bracketed".
  const activity = buildActivity(text, options).activity!;
  if (activityByText.size >= MEMO_SIZE) activityByText.delete(activityByText.keys().next().value!);
  activityByText.set(id, activity);
  return activity;
}

/** `targetText` is the value of the target= block, if there is one. */
export function activityOf(props: RuntimeProps, targetText: unknown): Activity {
  // The platform types kids as blocks; these are PassageKids (see loadPassage).
  return (props.kids as unknown as PassageKids).parsed
    ?? activityOfText(typeof targetText === 'string' ? targetText : '', optionsOf(props));
}
