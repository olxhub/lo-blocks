// packages/shared/components/blocks/language-arts/TextSelection/storedSelection.ts
//
// The value of the field `selection`: the learner's answer as it is stored.
//
//   { spans: [{ first: '#words', last: '#quickly' }], fingerprint: '79c605b3' }
//
// `spans` says what is selected (ids.ts, marks.ts), and `fingerprint` which
// text it was selected in. They are one value, so one write records an answer
// and the two cannot disagree.
//
// The passage can change after an answer is stored: an author edits it, it is
// shown in another language, or, with target=, the learner edits their own
// text. migrate() below decides what an old answer means on the new text.
//
// The fingerprint records which text the answer was made on. Today's rule does
// not use it. It is stored so that a later rule can tell that the text has
// changed, and so that an analyst can.

import { z } from 'zod';
import { epochOf } from '@/lib/crdt/docText';
import { normalize, untrustedSpansSchema, type UntrustedSpan } from './marks';
import type { Passage, StoredSelection, StoredSpan } from './types';

/** What storage may hold. Anything of another shape is read as no answer. */
const untrustedSelectionSchema = z.object({
  spans: untrustedSpansSchema,
  fingerprint: z.string(),
});

/**
 * A short hash of the passage's display text.
 *
 * This is the platform's FNV-1a, 32 bits in hex. It is synchronous and gives
 * the same result in every browser and session. Two different texts get the
 * same hash with a chance of 1 in 2^32; an answer made on one would then be
 * read on the other.
 */
export const fingerprintOf = ({ text }: Passage): string => epochOf(text);

/**
 * The migration rule: which spans of a stored answer still apply to this
 * passage, which may not be the one that the answer was made on.
 *
 * Today: all of them. readStored() then normalizes what this returns, which
 * drops every span with an ID that the passage does not have. So the whole
 * rule is: a span is kept while both of its IDs still refer to something.
 *
 * What that does, for the generated IDs of "Learners forget new words
 * quickly." with "Learners" selected (#Learners):
 *
 *   a word is added: "... new words very quickly."    still selected
 *   the word is changed: "Students forget ..."        dropped
 *   a copy is put before it: "Learners really forget. Learners forget ..."
 *                                  moves to the first "Learners". Wrong, and
 *                                  nothing reports it.
 *
 * The last case is accepted for now. A span also grows if words are added
 * between its two ends. Spans stored by an assigned ID (ids.ts) have neither
 * fault, which is one reason for an author to assign IDs.
 *
 * This rule is expected to become smarter, for example by using the
 * fingerprint to treat generated IDs with suspicion once the text has changed.
 * Such a rule replaces the body of this function and nothing else. It must
 * stay pure: reading never writes, so the stored answer is left as it was.
 */
export function migrate(
  _passage: Passage, { spans }: { spans: UntrustedSpan[]; fingerprint: string },
): UntrustedSpan[] {
  return spans;
}

/** Any stored value, as the canonical list of the spans that are selected in this passage. */
export function readStored(passage: Passage, stored: unknown): StoredSpan[] {
  const { data } = untrustedSelectionSchema.safeParse(stored);
  return data ? normalize(passage, migrate(passage, data)) : [];
}

/** The value to store for an answer made on this passage. `spans` come from marks.encode(). */
export const toStored = (passage: Passage, spans: StoredSpan[]): StoredSelection =>
  ({ spans, fingerprint: fingerprintOf(passage) });
