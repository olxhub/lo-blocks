// packages/shared/components/blocks/language-arts/TextSelection/authoring.ts
//
// Code shared by the two blocks whose tag holds an AuthoredSource:
// TextSelectionInput and SimpleTextSelection. (Terms: model.ts.)
//
// The file has two parts. The first is the five OLX attributes that both
// tags accept: pick, Categories, src, target and readonly.
//
// The second is the functions that obtain an Activity for a block.
// The text to select in reaches a block in one of three ways:
//
//   inline   The AuthoredSource is the content of the tag.
//   src=     The AuthoredSource is a file.
//   target=  There is no AuthoredSource. The DisplayText is the current
//            text of another block, such as an essay the learner is still
//            writing, and is not known until run time.
//
// For inline and src=, loadPassage() builds the Activity once, when
// course content loads. The lo-blocks platform stores that object as the
// block's kids, so an authoring error stops the content load and the browser
// never parses an AuthoredSource. For target=, the block's kids hold null,
// and activityOf() builds the Activity in the browser from the target
// block's current text. activityOf() returns the Activity in all
// three cases.

import { z } from 'zod';
import { src, z_olx_boolean, z_stateRef } from '@/lib/blocks/attributeSchemas';
import { extractTextFromXmlNodes, loadExternalSource } from '@/lib/content/parsers';
import type { RuntimeProps } from '@/lib/types';
import type { OLXLoadingError, OLXSourceLocation } from '@/lib/types/errors';
import { buildActivity, parse } from './passage';
import type { Activity, AuthoredSource, Diagnostic, PassageOptions, PickRule } from './model';

/** "noun, verb" -> ['noun', 'verb']. */
const namesIn = (list?: string) => list?.split(',').map(name => name.trim()) ?? [];

/** The OLX attributes that <TextSelectionInput> and <SimpleTextSelection> both accept. */
export const passageAttributes = {
  ...src,
  // TODO(later): a `piece` attribute for other kinds of Token than a word
  // (letters, syllables, punctuation): a rule in passage.tokenize() and a
  // form of Token SpanId in ids.ts for each.
  //
  // 'piece' and 'block' are the authors' words for a Token and a TextBlock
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
  /** Null with target=: the Passage is not known until run time. */
  parsed: Activity | null;
}

function optionsOf({ pick, categories }: Record<string, any>): PassageOptions {
  return { pick, categories: namesIn(categories) };
}

// --- Reporting an author's mistakes to the platform ---
//
// passage.ts reports each mistake as a Diagnostic (model.ts). A Diagnostic
// holds a range of the AuthoredSource and knows nothing of the lo-blocks
// platform. The platform's type for a problem in course content is
// OLXLoadingError (lib/types/errors.ts). loadingErrorOf() converts one
// Diagnostic into one OLXLoadingError, and loadPassage() hands the
// OLXLoadingErrors to the platform.
//
// Three things in this hand-over wait for a change in the platform. Each has
// a TODO here and a matching TODO in the platform file that it names.

/** The line and column of `offset` in `text`, both counted from 1, and where that line starts. */
function lineAndColumn(text: string, offset: number) {
  const lineStart = text.lastIndexOf('\n', offset - 1) + 1;
  return { lineStart, line: text.slice(0, lineStart).split('\n').length, column: offset - lineStart + 1 };
}

// An error message quotes the AuthoredSource around the mistake. A paragraph
// is often one very long line, so only an excerpt is shown: this many
// characters before the mistake, and this many in all.
const EXCERPT_LEAD = 30;
const EXCERPT_LENGTH = 90;

/**
 * A Diagnostic as an author reads it:
 *
 *   Line 4: The ID "claim" is already used in this passage.
 *       …evidence for the [second claim|claim] is weaker…
 *
 * The line is counted in the AuthoredSource. For src= that is the line of the
 * file. For an inline AuthoredSource it is counted from the opening tag, and
 * is not the line of the .olx file: see the TODO in loadPassage().
 */
function formatDiagnostic({ message, source: at }: Diagnostic, source: AuthoredSource): string {
  const { lineStart, line: number } = lineAndColumn(source, at.start);
  const line = source.slice(lineStart).split(/\r?\n/, 1)[0];
  const from = Math.max(0, at.start - lineStart - EXCERPT_LEAD);
  const excerpt = line.slice(from, from + EXCERPT_LENGTH);
  const cutBefore = from > 0 ? '…' : '';
  const cutAfter = from + EXCERPT_LENGTH < line.length ? '…' : '';
  return `Line ${number}: ${message}\n    ${cutBefore}${excerpt}${cutAfter}`;
}

/**
 * One Diagnostic as the platform's OLXLoadingError. `name` is the block, as
 * in '<TextSelectionInput id="verbs">'. `locate` gives the platform's
 * location for an offset in the AuthoredSource.
 */
function loadingErrorOf(
  diagnostic: Diagnostic, source: AuthoredSource, name: string,
  locate: (offset: number) => OLXSourceLocation,
): OLXLoadingError {
  const { severity, code, source: { start, end } } = diagnostic;
  return {
    // TODO(platform): OLXLoadingError has no severity, so a warning is given
    // the same type as an error. Until it has one, the severity is in
    // `technical`. See the TODO at z_olxLoadingErrorType in
    // lib/types/errors.ts.
    type: 'parse_error',
    title: severity === 'error' ? `Error in the passage of ${name}` : `Check the passage of ${name}`,
    message: formatDiagnostic(diagnostic, source),
    location: locate(start),
    // `code` names the kind of mistake, such as 'duplicate-span-id'. `range` is
    // the mistake's AuthoredSourceRange.
    technical: { severity, code, range: { start, end } },
  };
}

/**
 * The block's parser, run by the platform at content load. Reads the
 * AuthoredSource from the element's text or from src=, and returns the
 * Activity as kids.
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

  // TODO(platform): for an inline AuthoredSource, the platform does not tell
  // this parser where the element's text begins in the .olx file. So the
  // location names the files only, and the line in the message is counted
  // from the opening tag. See the TODO at the `parser({` call in
  // lib/content/parseOLX.ts.
  let locate = (_offset: number): OLXSourceLocation => ({ provenance: [olxFile, ...parseDeps] });
  if (attributes.src) {
    const loaded = await loadExternalSource({
      src: attributes.src, provider, source: olxFile, parseDeps,
    });
    source = loaded.text;
    parseDeps.push(loaded.dep);
    // The AuthoredSource is the whole file, so an offset in the
    // AuthoredSource is an offset in the file.
    locate = offset => {
      const { line, column } = lineAndColumn(loaded.text, offset);
      return { provenance: [loaded.dep], line, column, offset };
    };
  }

  const { tree, diagnostics: syntax } = parse(source);
  const { activity, diagnostics: model } = buildActivity(tree, optionsOf(attributes));
  const diagnostics = [...syntax, ...model];
  const found = diagnostics.map(diagnostic => loadingErrorOf(diagnostic, source, name, locate));
  if (!activity || diagnostics.some(({ severity }) => severity === 'error')) {
    // TODO(platform): a parser can replace its block with an error only by
    // throwing, and the platform keeps only the thrown message. So `found`
    // is joined into one text here, and each mistake's location and
    // `technical` are lost. When a parser can hand back OLXLoadingErrors for
    // its block, hand back `found`. See the TODO at `catch (parserError` in
    // lib/content/parseOLX.ts.
    throw new Error(`${name}\n${found.map(({ message }) => message).join('\n')}`);
  }
  errors.push(...found);
  return { type: 'parsed', parsed: activity };
}

// --- At run time ---

/** The activity that loadPassage() stored. Null with target=. */
export const parsedOf = (props: RuntimeProps) => (props.kids as unknown as PassageKids).parsed;

/** A target block's value as text. Empty until the block has a value. */
const textOf = (targetText: unknown) => (typeof targetText === 'string' ? targetText : '');

/**
 * The Activity, however the AuthoredSource was given: `parsed` if content load built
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
