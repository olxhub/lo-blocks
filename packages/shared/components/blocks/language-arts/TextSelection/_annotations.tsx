// packages/shared/components/blocks/language-arts/TextSelection/_annotations.tsx
//
// Draws the text of a passage with the learner's selection on it.
//
// A passage is a list of blocks: paragraphs, headings, list items. Rendering
// it is two separate jobs, and the block is where they meet:
//
//   _PassageView.tsx  knows the document: which element each block is (<p>,
//                     <h2>, <li>), and how list items nest. It knows nothing
//                     about selections.
//   this file         knows the selection: what goes inside one block's
//                     element. It knows nothing about the document around it.
//
// So _PassageView walks the blocks and, for each, asks contentOf() here for
// the content. That is why everything in this file works on one block.
//
// What is drawn inside a block depends on the view. For the paragraph
// "Learners forget new words quickly.", where each word is a choice and the
// learner has selected "forget":
//
//   Mark view  Each choice is a checkbox whose label is its text:
//                [Learners] [forget ✓] [new] [words] [quickly].
//              Linked text can be selected like any other, so a link is
//              drawn as a small arrow after the choice instead.
//   Read view  Ordinary text with working links; the selection is a <mark>:
//                Learners <mark>forget</mark> new words quickly.
//
// Everything here is a pure function of one `Annotations` object (below),
// which _TextSelectionInput.tsx builds from state at every render. There are
// no hooks and no state.
//
// The file is in the order the work happens:
//
//   1. Split a block into ranges (differently in each view).
//   2. Draw one range: annotated().
//   3. Add the word labels that follow a range: a category's name, or
//      "also fine" / "not this" when the answer is shown.

import React, { Fragment, type ReactNode } from 'react';
import type { AnswerRange } from './grading';
import { categoryOf, selectedRanges, type Marks, type SelectedRange } from './marks';
import { ChoiceControl } from './_ChoiceControl';
import { linksIn, renderInline, takes, type Link, type Part } from './_PassageView';
import { choiceIndices } from './indices';
import {
  NO_CATEGORY, type Block, type ChoiceIndex, type Passage, type TextRange,
} from './types';

// --- What the drawing is given ---
//
// The examples below all use one passage, a single paragraph with five
// choices:
//
//   text      "Learners forget new words quickly."
//   choices   0 "Learners" [0, 8)    1 "forget" [9, 15)   2 "new" [16, 19)
//             3 "words" [20, 25)     4 "quickly" [26, 33)
//
// The spaces and the full stop belong to no choice.

/**
 * An answer in both of its forms: the marks, and the text ranges they cover.
 * Marks answer "is choice 3 selected?"; ranges say where to draw.
 *
 * With "Learners" selected:
 *   ranges  [{ from: 0, to: 0, start: 0, end: 8, text: 'Learners', category: '' }]
 */
interface Marked {
  marks: Marks;
  ranges: SelectedRange[];
}

/**
 * One stretch of a block in the Mark view: a choice, or the text between two
 * choices. `content` is its text already rendered, with bold, images and so on.
 *
 * The example paragraph is ten parts: five choices, the four spaces between
 * them, and the full stop.
 *   { start: 0, end: 8, choiceIndex: 0, content: 'Learners', links: [] }
 *   { start: 8, end: 9, choiceIndex: null, content: ' ', links: [] }
 *   ...
 *   { start: 33, end: 34, choiceIndex: null, content: '.', links: [] }
 */
interface MarkPart extends Part {
  content: ReactNode;
  /** Links whose text ends inside this part. Their arrows are drawn after it. */
  links: Link[];
}

/** The parts of every block of a passage, built once by markParts(). */
export type MarkParts = Map<Block, MarkPart[]>;

/**
 * Everything the drawing depends on. The same Annotations always draw the
 * same thing.
 *
 * Example: "Learners" is selected, and the learner has pressed on "words" and
 * dragged to "quickly" without releasing yet.
 *   now.ranges   "Learners"
 *   next.ranges  "Learners", "words quickly"
 * The difference between the two is what is drawn as the drag's preview.
 */
export interface Annotations {
  passage: Passage;
  /** markParts(passage). Must keep its identity between renders, or every choice re-renders. */
  parts: MarkParts;
  /** The learner's stored answer. */
  now: Marked;
  /** The answer if the drag in progress were released now. With no drag, equal to `now`. */
  next: Marked;
  /**
   * The correct answer's ranges (grading.answerRanges), each with a role:
   * required, optional or decoy. Empty unless the answer is being shown.
   */
  answer: AnswerRange[];
  /** True in the Mark view, false in the Read view. */
  inMarkView: boolean;
  /** Prefix for the DOM ids of category labels. Unique to this block on the page. */
  id: string;
  /** Translates an i18n key. */
  t: (key: string, values?: Record<string, unknown>) => string;
  /**
   * Called when a checkbox is clicked. Must keep its identity between
   * renders, or every choice re-renders.
   */
  onToggle: (choiceIndex: ChoiceIndex) => void;
}

export const markedOf = (passage: Passage, marks: Marks): Marked =>
  ({ marks, ranges: selectedRanges(passage, marks) });

/**
 * Which highlight colour a category gets: its position in the declared list,
 * or 0 when the passage declares no categories. textselection.css has four.
 */
export const toneOf = ({ categories }: Passage, category: string) =>
  Math.max(0, categories.indexOf(category));

export function contentOf(annotations: Annotations, block: Block): ReactNode {
  return annotations.inMarkView
    ? markViewContent(annotations, block)
    : readViewContent(annotations, block);
}

// --- Helpers on text ranges ---

const covers = (outer: TextRange, inner: TextRange) =>
  outer.start <= inner.start && inner.end <= outer.end;

const endsIn = (range: TextRange) => ({ end }: TextRange) =>
  range.start < end && end <= range.end;

/**
 * Splits a range wherever one of `others` starts or ends inside it. Each
 * resulting piece is then wholly inside or wholly outside every other range,
 * so it can be drawn with one style.
 */
function cutAt({ start, end }: TextRange, others: TextRange[]): TextRange[] {
  const inside = others
    .flatMap(other => [other.start, other.end])
    .filter(edge => start < edge && edge < end);
  const edges = [...new Set([start, ...inside, end])].sort((a, b) => a - b);
  return edges.slice(1).map((edge, i) => ({ start: edges[i], end: edge }));
}

// --- 1. Splitting a block into ranges ---

function markViewContent(annotations: Annotations, block: Block): ReactNode {
  return annotations.parts.get(block)!.map(({ content, ...part }) =>
    annotated(annotations, part, content, part));
}

function readViewContent(annotations: Annotations, block: Block): ReactNode {
  const { passage: { text }, now, answer } = annotations;
  const links = linksIn(block.children);
  const inLink = (range: TextRange) => links.some(({ display }) => covers(display, range));
  return renderInline(block.children, { ...block.display, choiceIndex: null }, {
    // Inside a link, labels are held back and added after the <a>, so that a
    // category's name is not read out as part of the link text.
    text: range => cutAt(range, [...now.ranges, ...answer]).map(piece =>
      annotated(annotations, piece, text.slice(piece.start, piece.end), { labels: !inLink(piece) })),
    link: ({ href, display }, content) => (
      <>
        <a href={href}>{content}</a>
        {labelsAfter(annotations, display)}
      </>
    ),
  });
}

// Mark view. The split depends only on the passage, so it is built once per
// passage (markParts) and not at every render.

export const markParts = (passage: Passage): MarkParts =>
  new Map(passage.blocks.map(block => [block, buildParts(passage, block)]));

/**
 * A block as alternating parts: the text before the first choice, a choice,
 * the text between, and so on. A part with nothing to show is dropped; one
 * with no text may still hold an image.
 */
function buildParts({ text, choices }: Passage, { display, children }: Block): MarkPart[] {
  const links = linksIn(children);
  const parts: MarkPart[] = [];
  const add = (start: number, end: number, choiceIndex: ChoiceIndex | null) => {
    const part = { start, end, choiceIndex };
    const content = renderInline(children, part, {
      text: range => text.slice(range.start, range.end),
      link: (_, linked) => <span className="lo-text-selection__linked">{linked}</span>,
    });
    const endsHere = ({ display: { start, end } }: Link) =>
      takes(part, { start: Math.max(start, end - 1), end });
    if (content) parts.push({ ...part, content, links: links.filter(endsHere) });
  };
  let at = display.start;
  choiceIndices(choices).forEach(choiceIndex => {
    const { start, end } = choices[choiceIndex];
    if (start < display.start || end > display.end) return;
    add(at, start, null);
    add(start, end, choiceIndex);
    at = end;
  });
  add(at, display.end, null);
  return parts;
}

// --- 2. Drawing one range ---

interface AnnotationOptions {
  /** Set when the range is a choice; null for text that cannot be selected by itself. */
  choiceIndex?: ChoiceIndex | null;
  /** Links to draw as arrows after the range (Mark view). */
  links?: Link[];
  /** Whether to add the word labels after the range. False inside a link. */
  labels?: boolean;
}

/**
 * Draws one range, in either view. A choice becomes a checkbox; other text
 * becomes plain or highlighted text. Callers pass ranges that every selection
 * and answer range either covers completely or does not touch.
 */
function annotated(
  annotations: Annotations,
  range: TextRange,
  content: ReactNode,
  { choiceIndex = null, links = [], labels = true }: AnnotationOptions = {},
): ReactNode {
  const look = lookOf(annotations, range, choiceIndex);
  const text = answerText(annotations, range, content);
  return (
    <Fragment key={`${range.start}-${choiceIndex}`}>
      {choiceIndex === null
        ? highlight(annotations, look, text)
        : checkbox(annotations, range, choiceIndex, look, text)}
      {openers(annotations, links)}
      {labels && labelsAfter(annotations, range)}
    </Fragment>
  );
}

/** How one range should look, given the answer and any drag in progress. */
interface Look {
  /** Whether it is selected in `next`, the answer a release of the drag would give. */
  selected: boolean;
  /** Its category's colour (toneOf). */
  tone: number;
  /** Set while a drag would change it: releasing would select it or clear it. */
  preview?: 'select' | 'clear';
}

function lookOf(
  { passage, now, next }: Annotations, range: TextRange, choiceIndex: ChoiceIndex | null,
): Look {
  // The range's category in an answer; null when it is not selected there.
  const categoryIn = ({ marks, ranges }: Marked) => (choiceIndex === null
    ? ranges.find(selected => covers(selected, range))?.category ?? null
    : categoryOf(passage, marks, choiceIndex));
  const before = categoryIn(now);
  const after = categoryIn(next);
  return {
    selected: after !== null,
    tone: toneOf(passage, after ?? before ?? NO_CATEGORY),
    preview: changeOf(before, after),
  };
}

function changeOf(before: string | null, after: string | null): Look['preview'] {
  if (before === after) return undefined;
  return after === null ? 'clear' : 'select';
}

/** When the answer is shown and covers this range, wraps the content to style it by role. */
function answerText({ answer }: Annotations, range: TextRange, content: ReactNode): ReactNode {
  const role = answer.find(marked => covers(marked, range))?.role;
  if (!role) return content;
  return <span className="lo-text-selection__answer-text" data-role={role}>{content}</span>;
}

function checkbox(
  annotations: Annotations, choice: TextRange, choiceIndex: ChoiceIndex, look: Look,
  content: ReactNode,
): ReactNode {
  return (
    <ChoiceControl
      choiceIndex={choiceIndex}
      selected={look.selected}
      tone={look.tone}
      preview={look.preview}
      describedBy={labelIdsOf(annotations, choice)}
      onToggle={annotations.onToggle}
    >
      {content}
    </ChoiceControl>
  );
}

/** Text that is not a choice: highlighted if selected, or if a drag is about to clear it. */
function highlight({ inMarkView }: Annotations, look: Look, content: ReactNode): ReactNode {
  if (!look.selected && !look.preview) return content;
  const Highlight = inMarkView ? 'span' : 'mark';
  return (
    <Highlight
      className={look.selected ? 'lo-text-selection__selected' : undefined}
      data-tone={look.tone}
      data-preview={look.preview}
    >
      {content}
    </Highlight>
  );
}

/** Mark view: an arrow link after linked text, since clicking the text itself selects it. */
function openers({ passage, t }: Annotations, links: Link[]): ReactNode {
  return links.map(({ href, display: { start, end } }) => (
    <a
      key={start}
      href={href}
      className="lo-text-selection__open"
      aria-label={t('openLink', { text: passage.text.slice(start, end) || href })}
    >
      ↗
    </a>
  ));
}

// --- 3. Word labels after a range ---

/** i18n keys for the labels on optional and decoy text when the answer is shown. */
const ROLE_LABEL = { optional: 'answerOptional', decoy: 'answerDecoy' } as const;

const labelIdOf = ({ passage, id }: Annotations, { start, category }: SelectedRange) =>
  `${id}-category-${start}-${toneOf(passage, category)}`;

/** The ids of a choice's category labels, for its checkbox's aria-describedby. */
function labelIdsOf(annotations: Annotations, choice: TextRange): string | undefined {
  const { passage: { categories }, now } = annotations;
  if (!categories.length) return undefined;
  const ids = now.ranges
    .filter(selected => covers(selected, choice))
    .map(selected => labelIdOf(annotations, selected));
  return ids.join(' ') || undefined;
}

/**
 * The labels for every selection and answer range that ends inside `range`.
 *
 * A category label sits after its checkbox, not inside it, so it describes
 * the choice without becoming part of its name. Labels follow the stored
 * answer (`now`), not the drag preview: adding a label shifts the text after
 * it, and text must not move under a pointer that is dragging.
 *
 * When the answer is shown, optional and decoy text get a label. Required
 * text does not; it is listed below the passage instead.
 */
function labelsAfter(annotations: Annotations, range: TextRange): ReactNode {
  const { passage, now, answer, t } = annotations;
  return (
    <>
      {passage.categories.length > 0 && now.ranges.filter(endsIn(range)).map(selected => (
        <span
          key={labelIdOf(annotations, selected)}
          id={labelIdOf(annotations, selected)}
          className="lo-text-selection__category"
          data-tone={toneOf(passage, selected.category)}
          dir="auto"
        >
          {selected.category}
        </span>
      ))}
      {answer.filter(endsIn(range)).map(({ start, role }) => role !== 'required' && (
        <span key={start} className="lo-text-selection__category" data-role={role}>
          {t(ROLE_LABEL[role])}
        </span>
      ))}
    </>
  );
}
