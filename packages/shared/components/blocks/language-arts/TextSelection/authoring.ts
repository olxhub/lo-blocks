// packages/shared/components/blocks/language-arts/TextSelection/authoring.ts
//
// OLX element -> activity, at content load, for TextSelectionInput and
// SimpleTextSelection. The activity is stored as the input's kids. With
// target= the passage is known only at run time: activityOf() covers both.

import { z } from 'zod';
import { src, z_olx_boolean, z_stateRef } from '@/lib/blocks/attributeSchemas';
import { extractTextFromXmlNodes, loadExternalSource } from '@/lib/content/parsers';
import { epochOf } from '@/lib/crdt/docText';
import type { RuntimeProps } from '@/lib/types';
import type { OLXLoadingError } from '@/lib/types/errors';
import { buildActivity, parse } from './passage';
import type { Activity, Diagnostic, PassageOptions, PickRule } from './types';

const namesIn = (list?: string) => list?.split(',').map(name => name.trim()) ?? [];

export const passageAttributes = {
  ...src,
  // TODO(later): a `piece` attribute for other kinds of piece than a word
  // (letters, syllables, punctuation): a rule in passage.findPieces() and a
  // spelling in address.ts for each.
  pick: z.enum(['piece', 'between-cuts', 'block', 'bracketed']).default('piece')
    .describe('What one click selects: a piece, a stretch between cuts (§ or a line break), ' +
      'a block such as a paragraph or list item, or only what the author bracketed'),
  categories: z.string().optional()
    .refine(list => namesIn(list).every(name => /^[\p{L}\p{M}\p{N}_-]+$/u.test(name)),
      'must be names of letters, digits, "-" and "_", separated by commas.')
    .refine(list => new Set(namesIn(list)).size === namesIn(list).length, 'must not repeat a name.')
    .describe('Comma-separated categories that the learner can assign. The first is active initially'),
  target: z_stateRef.optional()
    .describe('ID of a block whose text is the passage, in place of src or inline text'),
  readonly: z_olx_boolean.optional()
    .describe('Show the selection without letting the learner change it'),
};

/** The `kids` of a TextSelectionInput, in the platform's shape for kids that are data. */
interface PassageKids {
  type: 'parsed';
  /** Null with target=. */
  parsed: Activity | null;
}

function optionsOf({ pick, categories }: Record<string, any>): PassageOptions {
  return { pick, categories: namesIn(categories) };
}

// A paragraph is often one long line, so a message shows only the text around
// the problem: this many UTF-16 units before it, and this many in all.
const EXCERPT_LEAD = 30;
const EXCERPT_LENGTH = 90;

function formatDiagnostic({ message, source: at }: Diagnostic, source: string): string {
  const lineStart = source.lastIndexOf('\n', at.start - 1) + 1;
  const line = source.slice(lineStart).split(/\r?\n/, 1)[0];
  const number = source.slice(0, lineStart).split('\n').length;
  const from = Math.max(0, at.start - lineStart - EXCERPT_LEAD);
  const excerpt = line.slice(from, from + EXCERPT_LENGTH);
  const cutBefore = from > 0 ? '…' : '';
  const cutAfter = from + EXCERPT_LENGTH < line.length ? '…' : '';
  return `Line ${number}: ${message}\n    ${cutBefore}${excerpt}${cutAfter}`;
}

/**
 * `ctx` is the platform's child-parser context; adds to its `parseDeps` and
 * `errors`. Throws on an authoring error, which parseOLX shows in place of the
 * block; warnings go to the load report.
 */
export async function loadPassage(ctx: any): Promise<PassageKids> {
  const {
    definitionKey, tag, attributes, rawKids, provider, source: olxFile, parseDeps, errors,
  } = ctx;
  const name = `<${tag} id="${definitionKey}">`;

  let source = extractTextFromXmlNodes(rawKids, { preserveWhitespace: true }) as string;
  const origins = [
    attributes.src && 'src=',
    attributes.target && 'target=',
    source.trim() && 'a passage of its own',
  ].filter(Boolean);
  if (origins.length > 1) throw new Error(`${name} has ${origins.join(' and ')}. Use only one.`);
  if (attributes.target) {
    if (attributes.pick === 'bracketed') {
      throw new Error(
        `${name} has target= and pick="bracketed", but another block's text has no brackets.`,
      );
    }
    return { type: 'parsed', parsed: null };
  }
  if (attributes.src) {
    const loaded = await loadExternalSource({
      src: attributes.src, provider, source: olxFile, parseDeps,
    });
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

/** The activity made at content load. Null with target=. */
export const parsedOf = (props: RuntimeProps) => (props.kids as unknown as PassageKids).parsed;

/** The text of a target block, given its value: none until it has one. */
const textOf = (targetText: unknown) => (typeof targetText === 'string' ? targetText : '');

/**
 * Names the text of a target block, to tell whether a stored answer was made
 * on this text (TextSelectionInput.ts, invariant 6). The platform's FNV-1a, 32
 * bits in hex: synchronous, and the same in every browser and session.
 * Equal texts have equal fingerprints. Two different texts share one with a
 * chance of 1 in 2^32, and then an answer made on one is read on the other.
 */
export const fingerprintOf = (targetText: unknown): string => epochOf(textOf(targetText));

/**
 * `parsed`, or with target= the activity of `targetText`, the value of the
 * target block. `pick` and `categories` are the attributes as authored.
 *
 * Built anew at each call: about 1.7 ms for 2,000 words. Whoever needs the
 * same object for the same text keeps it in a useMemo on these arguments.
 */
export function activityOf(
  parsed: Activity | null, targetText: unknown, pick: PickRule, categories: string | undefined,
): Activity {
  if (parsed) return parsed;
  // Never null: plain text has no key, and loadPassage refuses pick="bracketed".
  return buildActivity(textOf(targetText), { pick, categories: namesIn(categories) }).activity!;
}
