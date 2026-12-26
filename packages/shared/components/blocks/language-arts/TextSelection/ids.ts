// packages/shared/components/blocks/language-arts/TextSelection/ids.ts
//
// The IDs by which a stored answer refers to tokens and key spans.
// (Terms: model.ts.) Only this file knows how an ID is made and what an ID
// refers to.
//
// A stored answer does not hold token indices, because an index changes when
// an author inserts a word earlier in the authored source. A stored answer
// holds IDs.
//
// The file has three functions. generateTokenIds() gives each token its ID
// when passage.ts builds the tokens. idsOf() converts a token span into the
// pair of IDs to store. resolveIds() converts a stored pair of IDs back into
// a token span, or into null if the pair refers to no token span of the
// display text.
//
// Every token has a generated ID. An author may also assign an ID, as
// everywhere in OLX; today an author can assign one only to a key span. The
// two kinds of ID are told apart by a prefix:
//
//   Generated ID  "#forget.1". Begins with "#". Refers to one token.
//                 generateTokenIds() makes it from the token's text, so that a
//                 person can follow an event log. That is only how it is made:
//                 an ID is not a quotation, and must never be used as the text.
//   Assigned ID   "verb". No prefix. The author chose it. Today only a key span
//                 can be given one, as in [went|verb], and it refers to that
//                 key span, however many tokens it has.
//
// Why the generated kind carries the prefix, and not the assigned kind. The
// prefix says "nobody chose this; it came from the text as it was". So:
//
//   - The two kinds can never collide. An author is free to name a key span
//     "claim" in a passage that contains the word "claim", and assigning an ID
//     to one token can never make it a duplicate of another's generated ID.
//   - A reader of stored data sees which IDs an author stands behind. An
//     assigned ID keeps its meaning when the text is corrected or translated;
//     a generated ID is only as stable as the text around it.
//   - It leaves room for an author to keep a generated ID on purpose. After
//     correcting "Teh" to "The", writing the token's ID out as "#Teh" would
//     keep the answers stored for it. (There is no syntax for this yet.)
//
// A stored span has two IDs, `first` and `last`. It runs from the first token
// of what `first` refers to, through the last token of what `last` refers to.
// In the passage "I went home, then went out." the six tokens get the IDs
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
// The two IDs mark where a span begins and ends. They are not its text, and
// nothing in them shows what is between.
//
// Why a key span the author named is stored by that name: the name says what
// the text is for. A translated passage can have a key span "verb" too, though
// it shares no token with this one, and an analyst can count who selected the
// verb.
//
// A generated ID means something only in the passage it was generated for. If
// an earlier "went" is inserted above, "#went" is then that one, and a stored
// answer follows it there (selection.migrate() says what is done about
// a passage that changes).
//
// TODO(later): IDs that the author assigns to single tokens. The rules agreed
// for that, so that the generator below need not change:
//   - A generated ID counts every token with the same text, whether or not an
//     earlier one was assigned an ID. In "the dog ate the cat" the second
//     "the" is "#the.1" even if the first is assigned "art". So assigning an
//     ID never changes the ID of another token.
//   - An author may write a "#" ID out, to keep one that was once generated.
//     If it is the same as an ID still being generated for another token, that
//     is an authoring error.
// TODO(later): tokens within a word. Text that a learner is still editing needs
// stable IDs from the editor.

import { findToken, type Passage, type SpanEnds, type SpanId, type TokenSpan } from './model';

/** The one place where a string becomes a SpanId. */
const mint = (id: string) => id as SpanId;

/**
 * Generates an ID for each token, given the texts of all tokens in passage
 * order. passage.ts calls this once and keeps each ID on its token (Token.id).
 *
 * The ID is "#" and the token's text. Later tokens with the same text also get
 * a count: "#went", "#went.1", "#went.2". Case matters: "Went" is another text.
 *
 * A text that itself ends in a dot and digits gets a count even the first
 * time, so "3.5" has the ID "#3.5.0". Otherwise two tokens could share an ID:
 * in "3 3 3.1", the second token and the third would both be "#3.1". As it is,
 * their IDs are "#3", "#3.1" and "#3.1.0".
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
 * The ID that refers to the key span an author named `name`: the name itself.
 * The grammar allows only letters, digits, "-" and "_" in a name, so it cannot
 * begin with "#" and be taken for a generated ID.
 */
const assignedIdOf = (name: string) => mint(name);

/**
 * The IDs to store for a token span. If it is exactly a key span that the
 * author named, both are that key span's assigned ID. Otherwise they are the
 * IDs of its first and last tokens, also where a named key span begins or ends
 * there. So every token span has one stored form, and no two share it.
 */
export function idsOf({ tokens, key }: Passage, { first, last }: TokenSpan): SpanEnds {
  const named = key.find(keySpan => keySpan.id && keySpan.first === first && keySpan.last === last);
  if (!named?.id) return { first: tokens[first].id, last: tokens[last].id };
  const id = assignedIdOf(named.id);
  return { first: id, last: id };
}

/**
 * The token span that a stored span covers in this passage, or null. Takes any
 * strings, since what is in storage may not be the ID of anything here. Such a
 * string refers to nothing; the nearest match is never guessed.
 *
 * This accepts more than idsOf() writes. A named key span can be given by its
 * tokens, so an author can name a key span, which leaves the passage's text as
 * it was, without losing the answers stored for it. And the two kinds of ID can
 * be mixed: with [went|verb] in the passage at the top,
 * { first: 'verb', last: '#home' } is "went home".
 */
export function resolveIds(passage: Passage, ids: { first: string; last: string }): TokenSpan | null {
  const from = resolveId(passage, ids.first);
  const to = resolveId(passage, ids.last);
  if (!from || !to) return null;
  const { first } = from;
  const { last } = to;
  const { tokens } = passage;
  // A token span reads forwards, and stays inside one text block.
  return first <= last && tokens[first].textBlock === tokens[last].textBlock ? { first, last } : null;
}

/** The token span that one ID refers to, or null. */
function resolveId({ tokens, key }: Passage, id: string): TokenSpan | null {
  const token = findToken(tokens, candidate => candidate.id === id);
  if (token !== null) return { first: token, last: token };
  return key.find(keySpan => keySpan.id && assignedIdOf(keySpan.id) === id) ?? null;
}
