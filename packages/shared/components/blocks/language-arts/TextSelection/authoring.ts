// packages/shared/components/blocks/language-arts/TextSelection/authoring.ts
//
// Code shared by the two blocks whose tag holds an authored source:
// TextSelectionInput and SimpleTextSelection. (Terms: model.ts.)
//
// The file has two parts. The first is the five OLX attributes that both
// tags accept: pick, categories, src, target and readonly.
//
// The second is the functions that obtain an Activity object for a block.
// The text to select in reaches a block in one of three ways:
//
//   inline   The authored source is the content of the tag.
//   src=     The authored source is a file.
//   target=  There is no authored source. The display text is the current
//            text of another block, such as an essay the learner is still
//            writing, and is not known until run time.
//
// For inline and src=, loadPassage() builds the Activity object once, when
// course content loads. The lo-blocks platform stores that object as the
// block's kids, so an authoring error stops the content load and the browser
// never parses an authored source. For target=, the block's kids hold null,
// and activityOf() builds the Activity object in the browser from the target
// block's current text. activityOf() returns the Activity object in all
// three cases.

import { z } from 'zod';
import { src, z_olx_boolean, z_stateRef } from '@/lib/blocks/attributeSchemas';
import { extractTextFromXmlNodes, loadExternalSource } from '@/lib/content/parsers';
import type { RuntimeProps } from '@/lib/types';
import type { OLXLoadingError } from '@/lib/types/errors';
import { buildActivity, parse } from './passage';
import type { Activity, Diagnostic, PassageOptions, PickRule } from './model';

/** "noun, verb" -> ['noun', 'verb']. */
const namesIn = (list?: string) => list?.split(',').map(name => name.trim()) ?? [];

/** The OLX attributes that <TextSelectionInput> and <SimpleTextSelection> both accept. */
export const passageAttributes = {
  ...src,
  // TODO(later): a `piece` attribute for other kinds of token than a word
  // (letters, syllables, punctuation): a rule in passage.tokenize() and a
  // form of token ID in ids.ts for each.
  //
  // 'piece' and 'block' are the authors' words for a token and a text block
  // (PickRule in model.ts).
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

/**
 * What loadPassage() stores as the block's kids. `type: 'parsed'` is the
 * platform's shape for kids that are data and not child blocks.
 */
interface PassageKids {
  type: 'parsed';
  /** Null with target=: the passage is not known until run time. */
  parsed: Activity | null;
}

function optionsOf({ pick, categories }: Record<string, any>): PassageOptions {
  return { pick, categories: namesIn(categories) };
}

// An error message quotes the source around the problem. A paragraph is often
// one very long line, so only an excerpt is shown: this many characters before
// the problem, and this many in all.
const EXCERPT_LEAD = 30;
const EXCERPT_LENGTH = 90;

/**
 * A diagnostic as an author reads it:
 *
 *   Line 4: The ID "claim" is already used in this passage.
 *       …evidence for the [second claim|claim] is weaker…
 */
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
 * The block's parser, run by the platform at content load. Reads the passage
 * from the element's text or from src=, and returns the activity as kids.
 *
 * `ctx` is the platform's child-parser context. An authoring error is thrown,
 * and the platform shows it in place of the block. Warnings are added to
 * `ctx.errors`, which the load report lists. A file read through src= is
 * added to `ctx.parseDeps`, the files this content depends on.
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

/** The activity that loadPassage() stored. Null with target=. */
export const parsedOf = (props: RuntimeProps) => (props.kids as unknown as PassageKids).parsed;

/** A target block's value as text. Empty until the block has a value. */
const textOf = (targetText: unknown) => (typeof targetText === 'string' ? targetText : '');

/**
 * The activity, however the passage was given: `parsed` if content load built
 * one, otherwise (target=) one built now from `targetText`, the target
 * block's current value. `pick` and `categories` are the attributes as
 * authored.
 *
 * For target= this builds a new activity at every call: about 1.7 ms for
 * 2,000 words. It is not cached here. A caller that needs the same object for
 * the same text wraps the call in useMemo.
 */
export function activityOf(
  parsed: Activity | null, targetText: unknown, pick: PickRule, categories: string | undefined,
): Activity {
  if (parsed) return parsed;
  // Never null: plain text has no key, and loadPassage refuses pick="bracketed".
  return buildActivity(textOf(targetText), { pick, categories: namesIn(categories) }).activity!;
}
