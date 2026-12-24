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
// The fingerprint is needed because a token's ID means something only in the
// passage it was generated for. Suppose "Learners" is selected in "Learners
// forget new words quickly.", and the author then inserts a sentence before it
// that also contains "Learners". The stored ID would now refer to the inserted
// word, and nobody would notice.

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
 * Today: all of them if the text is exactly the same, and otherwise none.
 *
 * This rule is expected to become smarter. When a learner switches language,
 * for example, spans stored by an assigned ID could carry over while those
 * stored by token ID are dropped. Such a rule replaces the body of this
 * function and nothing else. What it returns need not fit the passage, since
 * readStored() normalizes it. It must stay pure: reading never writes, so the
 * stored answer is left as it was.
 */
export function migrate(
  passage: Passage, { spans, fingerprint }: { spans: UntrustedSpan[]; fingerprint: string },
): UntrustedSpan[] {
  return fingerprint === fingerprintOf(passage) ? spans : [];
}

/** Any stored value, as the canonical list of the spans that are selected in this passage. */
export function readStored(passage: Passage, stored: unknown): StoredSpan[] {
  const { data } = untrustedSelectionSchema.safeParse(stored);
  return data ? normalize(passage, migrate(passage, data)) : [];
}

/** The value to store for an answer made on this passage. `spans` come from marks.encode(). */
export const toStored = (passage: Passage, spans: StoredSpan[]): StoredSelection =>
  ({ spans, fingerprint: fingerprintOf(passage) });
