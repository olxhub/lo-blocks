// packages/shared/components/blocks/language-arts/TextSelection/ids.ts
//
// The SpanIds by which a StoredSelection refers to Tokens and KeySpans.
// (Terms: model.ts.) Only this file knows how a SpanId is made and what a SpanId
// refers to.
//
// A StoredSelection does not hold Token indices, because an index changes when
// an author inserts a word earlier in the AuthoredSource. A StoredSelection
// holds SpanIds.
//
// The file has three functions. generateTokenIds() gives each Token its SpanId
// when passage.ts builds the Tokens. idsOf() converts a TokenSpan into the
// pair of SpanIds to store. resolveIds() converts a stored pair of SpanIds back into
// a TokenSpan, or into null if the pair refers to no TokenSpan of the
// DisplayText.
//
// Every Token has a generated SpanId. An author may also assign a SpanId, as
// everywhere in OLX; today an author can assign one only to a KeySpan. The
// two kinds of SpanId are told apart by a prefix:
//
//   Generated  "#forget.1". Begins with "#". Refers to one Token.
//              generateTokenIds() makes it from the Token's text, so that a
//              person can follow an event log. That is only how it is made:
//              a SpanId is not a quotation, and must never be used as the
//              text.
//   Assigned   "verb". No prefix. The author chose it. Today only a KeySpan
//              can be given one, as in [went|verb], and it refers to that
//              KeySpan, however many Tokens it has.
//
// Why the generated kind carries the prefix, and not the assigned kind. The
// prefix says "nobody chose this; it came from the text as it was". So:
//
//   - The two kinds can never collide. An author is free to name a KeySpan
//     "claim" in a DisplayText that contains the word "claim", and assigning a SpanId
//     to one Token can never make it a duplicate of another's generated SpanId.
//   - A reader of stored data sees which SpanIds an author stands behind. An
//     assigned SpanId keeps its meaning when the text is corrected or translated;
//     a generated SpanId is only as stable as the text around it.
//   - It leaves room for an author to keep a generated SpanId on purpose. After
//     correcting "Teh" to "The", writing the Token's SpanId out as "#Teh" would
//     keep the StoredSpans that refer to it. (There is no syntax for this yet.)
//
// A StoredSpan has two SpanIds, `first` and `last`. It runs from the first Token
// of what `first` refers to, through the last Token of what `last` refers to.
// In the DisplayText "I went home, then went out." the six Tokens get the SpanIds
//
//   #I   #went   #home   #then   #went.1   #out
//
// and these are some of its spans:
//
//   the first "went"           { first: '#went', last: '#went' }
//   "home, then went"          { first: '#home', last: '#went.1' }
//   the first "went", if the
//   source has [went|verb]     { first: 'verb', last: 'verb' }
//
// The two SpanIds mark where a span begins and ends. They are not its text, and
// nothing in them shows what is between.
//
// Why a KeySpan the author named is stored by that name: the name says what
// the text is for. A translated Passage can have a KeySpan "verb" too, though
// it shares no Token with this one, and an analyst can count who selected the
// verb.
//
// A generated SpanId means something only in the Passage it was generated for. If
// an earlier "went" is inserted above, "#went" is then that one, and a
// StoredSelection follows it there (selection.migrate() says what is done about
// a Passage that changes).
//
// TODO(later): SpanIds that the author assigns to single Tokens. The rules agreed
// for that, so that the generator below need not change:
//   - A generated SpanId counts every Token with the same text, whether or not an
//     earlier one was assigned a SpanId. In "the dog ate the cat" the second
//     "the" is "#the.1" even if the first is assigned "art". So assigning an
//     SpanId never changes the SpanId of another Token.
//   - An author may write a "#" SpanId out, to keep one that was once generated.
//     If it is the same as a SpanId still being generated for another Token, that
//     is an authoring error.
// TODO(later): Tokens within a word. Text that a learner is still editing needs
// stable SpanIds from the editor.

import { findToken, type Passage, type SpanEnds, type SpanId, type TokenSpan } from './model';

/** The one place where a string becomes a SpanId. */
const mint = (id: string) => id as SpanId;

/**
 * Generates a SpanId for each Token, given the texts of all Tokens in the order
 * of the DisplayText. passage.ts calls this once and keeps each SpanId on its Token (Token.id).
 *
 * The SpanId is "#" and the Token's text. Later Tokens with the same text also get
 * a count: "#went", "#went.1", "#went.2". Case matters: "Went" is another text.
 *
 * A text that itself ends in a dot and digits gets a count even the first
 * time, so "3.5" has the SpanId "#3.5.0". Otherwise two Tokens could share a SpanId:
 * in "3 3 3.1", the second Token and the third would both be "#3.1". As it is,
 * their SpanIds are "#3", "#3.1" and "#3.1.0".
 */
export function generateTokenIds(texts: string[]): SpanId[] {
  const seen = new Map<string, number>();
  return texts.map(written => {
    // Composed and decomposed forms of one word count as the same text.
    const text = written.normalize('NFC');
    const occurrence = seen.get(text) ?? 0;
    seen.set(text, occurrence + 1);
    const counted = occurrence > 0 || /\.[0-9]+$/.test(text);
    return mint(counted ? `#${text}.${occurrence}` : `#${text}`);
  });
}

/**
 * The SpanId that refers to the KeySpan an author named `name`: the name itself.
 * The grammar allows only letters, digits, "-" and "_" in a name, so it cannot
 * begin with "#" and be taken for a generated SpanId.
 */
const assignedIdOf = (name: string) => mint(name);

/**
 * The SpanIds to store for a TokenSpan. If it is exactly a KeySpan that the
 * author named, both are that KeySpan's assigned SpanId. Otherwise they are the
 * SpanIds of its first and last Tokens, also where a named KeySpan begins or ends
 * there. So every TokenSpan has one stored form, and no two share it.
 */
export function idsOf({ tokens, key }: Passage, { first, last }: TokenSpan): SpanEnds {
  const named = key.find(keySpan => keySpan.id && keySpan.first === first && keySpan.last === last);
  if (!named?.id) return { first: tokens[first].id, last: tokens[last].id };
  const id = assignedIdOf(named.id);
  return { first: id, last: id };
}

/**
 * The TokenSpan that a StoredSpan covers in this Passage, or null. Takes any
 * strings, since what is in storage may not be the SpanId of anything here. Such a
 * string refers to nothing; the nearest match is never guessed.
 *
 * This accepts more than idsOf() writes. A named KeySpan can be given by its
 * Tokens, so an author can name a KeySpan, which leaves the DisplayText as
 * it was, without losing the StoredSpans that refer to it. And the two kinds of SpanId can
 * be mixed: with [went|verb] in the example at the top,
 * { first: 'verb', last: '#home' } is "went home".
 */
export function resolveIds(passage: Passage, ids: { first: string; last: string }): TokenSpan | null {
  const from = resolveId(passage, ids.first);
  const to = resolveId(passage, ids.last);
  if (!from || !to) return null;
  const { first } = from;
  const { last } = to;
  const { tokens } = passage;
  // A TokenSpan reads forwards, and stays inside one TextBlock.
  return first <= last && tokens[first].textBlock === tokens[last].textBlock ? { first, last } : null;
}

/** The TokenSpan that one SpanId refers to, or null. */
function resolveId({ tokens, key }: Passage, id: string): TokenSpan | null {
  const token = findToken(tokens, candidate => candidate.id === id);
  if (token !== null) return { first: token, last: token };
  return key.find(keySpan => keySpan.id && assignedIdOf(keySpan.id) === id) ?? null;
}
