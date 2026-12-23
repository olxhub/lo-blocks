// packages/shared/components/blocks/language-arts/TextSelection/tokenizer.ts
//
// Tokenizers: display text -> atomic tokens. Learner answers are stored as
// token indices, so any change in output needs a version bump and a migration.
//
// Explicit regexes, not Intl.Segmenter, whose output varies by runtime.

import type { Block, Span } from './types';

export interface Tokenizer {
  name: string;
  version: number;
  /**
   * Non-overlapping, non-empty, ascending display ranges. No token may contain
   * a newline. The tree is for strategies which read authored structure.
   */
  tokenize(text: string, blocks: Block[]): Span[];
}

// Future strategies are further Tokenizer values, chosen by an authored option:
//   word+punct  punctuation marks are tokens too ("find the misplaced comma")
//   grapheme    one token per user-perceived character
//   syllable    word tokens split at an authored tree node ("which is stressed?")
//   CJK, Thai   `word` makes one token of an unspaced run; these need a pinned
//               dictionary or authored boundaries

// The rule of thumb is that a token is what a reader would point at as one
// thing. Punctuation and whitespace are not tokens.

// One reference, not a dozen fragments. Must end in a letter, digit or slash,
// which leaves out the sentence's own punctuation.
const URL = String.raw`https?:\/\/[^\s<>"“”—]*[\p{L}\p{N}\/]`;
const DOI = String.raw`10\.\p{Nd}{4,9}\/[^\s<>"“”—]*[\p{L}\p{N}]`;

// U.S., e.g., a.m. -- with the final period, even when it also ends a sentence.
const INITIALISM = String.raw`(?:\p{L}\.){2,}(?![\p{L}\p{N}])`;

// 48,414   3.5   5695–5709   $20   67%   10.5kg   1st
// Without the currency or percent sign, selected text reused later misleads.
const NUMBER = String.raw`\p{Sc}?\p{N}+(?:[.,–]\p{N}+)*(?:%|[\p{L}\p{M}\p{N}]*)`;

// Zero-width (non-)joiners occur inside words in Persian and Indic scripts;
// a soft hyphen is invisible.
const LETTERS = String.raw`\p{L}[\p{L}\p{M}\p{N}\u200C\u200D\u00AD]*`;

// Apostrophes (straight or curly) and hyphens join: don't, climate-related.
// They must be internal, since a final one may be a closing quote: workers'.
// Dashes and slashes separate: risks—including, majority–Black, and/or.
const PART = `(?:${NUMBER}|${LETTERS})`;
const WORD = String.raw`${PART}(?:['’\-\u2010\u2011]${PART})*`;

const PATTERN = new RegExp([URL, DOI, INITIALISM, WORD].join('|'), 'gu');

export const wordTokenizer: Tokenizer = {
  name: 'word',
  version: 1,
  tokenize: text => Array.from(text.matchAll(PATTERN), match => ({
    start: match.index!,
    end: match.index! + match[0].length,
  })),
};
