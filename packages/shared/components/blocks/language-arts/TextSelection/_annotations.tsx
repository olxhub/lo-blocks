// packages/shared/components/blocks/language-arts/TextSelection/_annotations.tsx
//
// Draws the text of a passage with the learner's selection on it.
//
// A passage is a list of text blocks: paragraphs, headings, list items.
// Rendering it is two separate jobs, and the text block is where they meet:
//
//   _PassageView.tsx  knows the document: which element each text block is
//                     (<p>, <h3>, <li>), and how list items nest. It knows
//                     nothing about selections.
//   this file         knows the selection: what goes inside one text block's
//                     element. It knows nothing about the document around it.
//
// So _PassageView walks the text blocks and, for each, asks contentOf() here
// for the content. That is why everything in this file works on one text
// block.
//
// What is drawn inside a text block depends on the rendering. For the
// paragraph "Learners forget new words quickly.", where each word is a
// selectable span and the learner has selected "forget":
//
//   Editable rendering
//     Each selectable span is a checkbox whose label is its text:
//       [Learners] [forget ✓] [new] [words] [quickly].
//     Linked text can be selected like any other, so a link is drawn as a
//     small arrow after the selectable span instead.
//   Read-only rendering
//     Ordinary text with working links; the selection is a <mark>:
//       Learners <mark>forget</mark> new words quickly.
//
// Everything here is a pure function of one `SelectionRenderState` object
// (below), which _TextSelectionInput.tsx builds from state at every render.
// There are no hooks and no state.
//
// The file is in the order the work happens:
//
//   1. Split a text block into ranges (differently in each rendering).
//   2. Draw one range: annotated().
//   3. Add the word labels that follow a range: a category's name, or
//      "also fine" / "not this" when the answer is shown.

import React, { Fragment, type ReactNode } from 'react';
import type { AnswerRange } from './grading';
import { categoryOf, selectedRanges, type Marks, type SelectedRange } from './marks';
import { SelectableControl } from './_ChoiceControl';
import { linksIn, renderInline, takes, type Link, type TextSlice } from './_PassageView';
import { selectableIndices } from './indices';
import {
  NO_CATEGORY, type Passage, type SelectableIndex, type TextBlock, type TextRange,
} from './types';

// --- What the drawing is given ---
//
// The examples below all use one passage, a single paragraph with five
// selectable spans:
//
//   text         "Learners forget new words quickly."
//   selectables  0 "Learners" [0, 8)    1 "forget" [9, 15)   2 "new" [16, 19)
//                3 "words" [20, 25)     4 "quickly" [26, 33)
//
// The spaces and the full stop belong to no selectable span.

/**
 * An answer in both of its forms: the marks, and the text ranges they cover.
 * Marks answer "is selectable span 3 selected?"; ranges say where to draw.
 *
 * With "Learners" selected:
 *   ranges  [{ from: 0, to: 0, start: 0, end: 8, text: 'Learners', category: '' }]
 */
interface Marked {
  marks: Marks;
  ranges: SelectedRange[];
}

/**
 * One slice of a text block in the editable rendering: a selectable span, or
 * the text between two selectable spans. `content` is its text already
 * rendered, with bold, images and so on.
 *
 * The example paragraph is ten slices: five selectable spans, the four spaces
 * between them, and the full stop.
 *   { start: 0, end: 8, selectableIndex: 0, content: 'Learners', links: [] }
 *   { start: 8, end: 9, selectableIndex: null, content: ' ', links: [] }
 *   ...
 *   { start: 33, end: 34, selectableIndex: null, content: '.', links: [] }
 */
interface SelectableSlice extends TextSlice {
  content: ReactNode;
  /** Links whose text ends inside this slice. Their arrows are drawn after it. */
  links: Link[];
}

/** The slices of every text block of a passage, built once by selectableSlicesOf(). */
export type SelectableSlices = Map<TextBlock, SelectableSlice[]>;

/**
 * Everything the drawing depends on. The same SelectionRenderState always
 * draws the same thing.
 *
 * Example: "Learners" is selected, and the learner has pressed on "words" and
 * dragged to "quickly" without releasing yet.
 *   now.ranges   "Learners"
 *   next.ranges  "Learners", "words quickly"
 * The difference between the two is what is drawn as the drag's preview.
 */
export interface SelectionRenderState {
  passage: Passage;
  /**
   * selectableSlicesOf(passage). Must keep its identity between renders, or
   * every selectable span re-renders.
   */
  slices: SelectableSlices;
  /** The learner's stored answer. */
  now: Marked;
  /** The answer if the drag in progress were released now. With no drag, equal to `now`. */
  next: Marked;
  /**
   * The correct answer's ranges (grading.answerRanges), each with a role:
   * required, optional or decoy. Empty unless the answer is being shown.
   */
  answer: AnswerRange[];
  /** True in the editable rendering, false in the read-only rendering. */
  editable: boolean;
  /** Prefix for the DOM ids of category labels. Unique to this block on the page. */
  id: string;
  /** Translates an i18n key. */
  t: (key: string, values?: Record<string, unknown>) => string;
  /**
   * Called when a checkbox is clicked. Must keep its identity between
   * renders, or every selectable span re-renders.
   */
  onToggle: (selectableIndex: SelectableIndex) => void;
}

export const markedOf = (passage: Passage, marks: Marks): Marked =>
  ({ marks, ranges: selectedRanges(passage, marks) });

/**
 * Which highlight colour a category gets: its position in the declared list,
 * or 0 when the passage declares no categories. textselection.css has four.
 */
export const toneOf = ({ categories }: Passage, category: string) =>
  Math.max(0, categories.indexOf(category));

export function contentOf(renderState: SelectionRenderState, textBlock: TextBlock): ReactNode {
  return renderState.editable
    ? editableContent(renderState, textBlock)
    : readOnlyContent(renderState, textBlock);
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

// --- 1. Splitting a text block into ranges ---

function editableContent(renderState: SelectionRenderState, textBlock: TextBlock): ReactNode {
  return renderState.slices.get(textBlock)!.map(({ content, ...slice }) =>
    annotated(renderState, slice, content, slice));
}

function readOnlyContent(renderState: SelectionRenderState, textBlock: TextBlock): ReactNode {
  const { passage: { text }, now, answer } = renderState;
  const links = linksIn(textBlock.children);
  const inLink = (range: TextRange) => links.some(({ display }) => covers(display, range));
  return renderInline(textBlock.children, { ...textBlock.display, selectableIndex: null }, {
    // Inside a link, labels are held back and added after the <a>, so that a
    // category's name is not read out as part of the link text.
    text: range => cutAt(range, [...now.ranges, ...answer]).map(piece =>
      annotated(renderState, piece, text.slice(piece.start, piece.end), { labels: !inLink(piece) })),
    link: ({ href, display }, content) => (
      <>
        <a href={href}>{content}</a>
        {labelsAfter(renderState, display)}
      </>
    ),
  });
}

// Editable rendering. The split depends only on the passage, so it is built
// once per passage (selectableSlicesOf) and not at every render.

export const selectableSlicesOf = (passage: Passage): SelectableSlices =>
  new Map(passage.textBlocks.map(textBlock => [textBlock, buildSlices(passage, textBlock)]));

/**
 * A text block as alternating slices: the text before the first selectable
 * span, a selectable span, the text between, and so on. A slice with nothing
 * to show is dropped; one with no text may still hold an image.
 */
function buildSlices(
  { text, selectables }: Passage, { display, children }: TextBlock,
): SelectableSlice[] {
  const links = linksIn(children);
  const slices: SelectableSlice[] = [];
  const add = (start: number, end: number, selectableIndex: SelectableIndex | null) => {
    const slice = { start, end, selectableIndex };
    const content = renderInline(children, slice, {
      text: range => text.slice(range.start, range.end),
      link: (_, linked) => <span className="lo-text-selection__linked">{linked}</span>,
    });
    const endsHere = ({ display: { start, end } }: Link) =>
      takes(slice, { start: Math.max(start, end - 1), end });
    if (content) slices.push({ ...slice, content, links: links.filter(endsHere) });
  };
  let at = display.start;
  selectableIndices(selectables).forEach(selectableIndex => {
    const { start, end } = selectables[selectableIndex];
    if (start < display.start || end > display.end) return;
    add(at, start, null);
    add(start, end, selectableIndex);
    at = end;
  });
  add(at, display.end, null);
  return slices;
}

// --- 2. Drawing one range ---

interface AnnotationOptions {
  /** Set when the range is a selectable span; null for text that cannot be selected by itself. */
  selectableIndex?: SelectableIndex | null;
  /** Links to draw as arrows after the range (editable rendering). */
  links?: Link[];
  /** Whether to add the word labels after the range. False inside a link. */
  labels?: boolean;
}

/**
 * Draws one range, in either rendering. A selectable span becomes a checkbox;
 * other text becomes plain or highlighted text. Callers pass ranges that every selection
 * and answer range either covers completely or does not touch.
 */
function annotated(
  renderState: SelectionRenderState,
  range: TextRange,
  content: ReactNode,
  { selectableIndex = null, links = [], labels = true }: AnnotationOptions = {},
): ReactNode {
  const look = lookOf(renderState, range, selectableIndex);
  const text = answerText(renderState, range, content);
  return (
    <Fragment key={`${range.start}-${selectableIndex}`}>
      {selectableIndex === null
        ? highlight(renderState, look, text)
        : checkbox(renderState, range, selectableIndex, look, text)}
      {openers(renderState, links)}
      {labels && labelsAfter(renderState, range)}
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
  { passage, now, next }: SelectionRenderState,
  range: TextRange,
  selectableIndex: SelectableIndex | null,
): Look {
  // The range's category in an answer; null when it is not selected there.
  const categoryIn = ({ marks, ranges }: Marked) => (selectableIndex === null
    ? ranges.find(selected => covers(selected, range))?.category ?? null
    : categoryOf(passage, marks, selectableIndex));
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
function answerText(
  { answer }: SelectionRenderState, range: TextRange, content: ReactNode,
): ReactNode {
  const role = answer.find(marked => covers(marked, range))?.role;
  if (!role) return content;
  return <span className="lo-text-selection__answer-text" data-role={role}>{content}</span>;
}

function checkbox(
  renderState: SelectionRenderState,
  selectable: TextRange,
  selectableIndex: SelectableIndex,
  look: Look,
  content: ReactNode,
): ReactNode {
  return (
    <SelectableControl
      selectableIndex={selectableIndex}
      selected={look.selected}
      tone={look.tone}
      preview={look.preview}
      describedBy={labelIdsOf(renderState, selectable)}
      onToggle={renderState.onToggle}
    >
      {content}
    </SelectableControl>
  );
}

/** Text that is not a selectable span: highlighted if selected, or if a drag is about to clear it. */
function highlight({ editable }: SelectionRenderState, look: Look, content: ReactNode): ReactNode {
  if (!look.selected && !look.preview) return content;
  const Highlight = editable ? 'span' : 'mark';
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

/** Editable rendering: an arrow link after linked text, since clicking the text itself selects it. */
function openers({ passage, t }: SelectionRenderState, links: Link[]): ReactNode {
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

const labelIdOf = ({ passage, id }: SelectionRenderState, { start, category }: SelectedRange) =>
  `${id}-category-${start}-${toneOf(passage, category)}`;

/** The ids of a selectable span's category labels, for its checkbox's aria-describedby. */
function labelIdsOf(renderState: SelectionRenderState, selectable: TextRange): string | undefined {
  const { passage: { categories }, now } = renderState;
  if (!categories.length) return undefined;
  const ids = now.ranges
    .filter(selected => covers(selected, selectable))
    .map(selected => labelIdOf(renderState, selected));
  return ids.join(' ') || undefined;
}

/**
 * The labels for every selection and answer range that ends inside `range`.
 *
 * A category label sits after its checkbox, not inside it, so it describes
 * the selectable span without becoming part of its name. Labels follow the
 * stored answer (`now`), not the drag preview: adding a label shifts the text
 * after it, and text must not move under a pointer that is dragging.
 *
 * When the answer is shown, optional and decoy text get a label. Required
 * text does not; it is listed below the passage instead.
 */
function labelsAfter(renderState: SelectionRenderState, range: TextRange): ReactNode {
  const { passage, now, answer, t } = renderState;
  return (
    <>
      {passage.categories.length > 0 && now.ranges.filter(endsIn(range)).map(selected => (
        <span
          key={labelIdOf(renderState, selected)}
          id={labelIdOf(renderState, selected)}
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
