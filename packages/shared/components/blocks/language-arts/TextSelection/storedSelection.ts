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
// The fingerprint records which text the answer was made on. The rule in use
// today does not read it; the other rule below does. It is stored so that any
// rule, and an analyst, can tell that the text has changed.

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

// --- Migration: what a stored answer means on a passage that has changed ---
//
// We do not yet know the right rule, and want to experiment. So there is more
// than one rule here, and a constant that picks one. Keeping two alive is
// deliberate: it keeps the code honest that the rule can be swapped, where a
// single rule would soon be assumed everywhere.
//
// A rule gets the passage as it is now and the stored answer, and returns the
// spans that still apply. readStored() normalizes what it returns, which drops
// every span with an ID that the passage does not have. A rule must be pure:
// reading never writes, so the stored answer is left as it was.

type MigrationRule = (
  passage: Passage, stored: { spans: UntrustedSpan[]; fingerprint: string },
) => UntrustedSpan[];

export const MIGRATION_RULES = {
  /**
   * Keep a span while both of its IDs still refer to something.
   *
   * For "Learners" selected in "Learners forget new words quickly."
   * (#Learners):
   *
   *   a word is added: "... new words very quickly."    still selected
   *   the word is changed: "Students forget ..."        dropped
   *   a copy is put before it: "Learners really forget. Learners forget ..."
   *                                  moves to the first "Learners". Wrong, and
   *                                  nothing reports it.
   *
   * A span also grows if words are added between its two ends. Spans stored
   * by an assigned ID (ids.ts) have neither fault, which is one reason for an
   * author to assign IDs.
   */
  keepWhileIdsExist: (_passage, { spans }) => spans,

  /**
   * Keep the answer only on exactly the text it was made on, by its
   * fingerprint. Never wrong about which words are selected, but an author's
   * typo fix, a change of language or one keystroke in a learner's draft
   * empties the answer.
   */
  exactTextOnly: (passage, { spans, fingerprint }) =>
    (fingerprint === fingerprintOf(passage) ? spans : []),
} satisfies Record<string, MigrationRule>;

/**
 * The rule in use, for authored passages and for a learner's own text alike.
 * To experiment, change this line, or add a rule above: for example one that
 * keeps spans with assigned IDs always, and those with generated IDs only
 * while the fingerprint matches.
 */
export const migrate: MigrationRule = MIGRATION_RULES.keepWhileIdsExist;

/** Any stored value, as the canonical list of the spans that are selected in this passage. */
export function readStored(passage: Passage, stored: unknown): StoredSpan[] {
  const { data } = untrustedSelectionSchema.safeParse(stored);
  return data ? normalize(passage, migrate(passage, data)) : [];
}

/** The value to store for an answer made on this passage. `spans` come from marks.encode(). */
export const toStored = (passage: Passage, spans: StoredSpan[]): StoredSelection =>
  ({ spans, fingerprint: fingerprintOf(passage) });
