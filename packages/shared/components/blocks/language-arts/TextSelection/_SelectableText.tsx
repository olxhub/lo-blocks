// packages/shared/components/blocks/language-arts/TextSelection/_SelectableText.tsx
//
// Draws the display text of one Passage object as HTML, with one answer
// shown on that display text. (Terms: model.ts.) The functions in this file
// hold no state.
//
// The prop `editable` chooses between two drawings of the same display text.
//
//   editable    Each selectable span is a checkbox whose label is the
//               selectable span's text (_SelectableControl.tsx). The learner
//               selects with a click, a drag or the keyboard.
//   read-only   Plain prose with the selected text highlighted and no
//               checkboxes. Links work. A TextSelectionInput with
//               readonly="true" uses this drawing, and so does the display
//               of the correct answer.
//
// The file is in the order that the HTML nests in the editable drawing.
// First, each text block becomes its element: <p>, <h3> to <h6>, <li> or
// <blockquote>. Second, the content of one text block is cut into slices:
// one slice for each selectable span, and one for the text between two
// neighbouring selectable spans. Third, the inline markup inside one slice
// is drawn: emphasis, links and images.
//
//   SelectableText              1. the display text as a whole
//     drawLists                    list items, nested into <ul> and <ol>
//     drawTextBlockContent      2. the content of one text block
//       drawEditableContent        the editable drawing
//       drawReadOnlyContent        the read-only drawing
//         drawSlice                one slice: checkbox, highlight or plain text
//         drawLabels               the words after a slice, such as a category
//     drawInline                3. the inline markup inside one slice
//
// The slices of the editable drawing are cut by selectableSlicesOf(), which
// _TextSelectionInput.tsx calls once for each Passage object, because every
// checkbox re-renders when its content is a new object.
//
// In the read-only drawing, steps two and three nest the other way round. The
// inline markup of the whole text block is drawn first. Each piece of text
// inside that markup is then cut into slices wherever a selected token span
// begins or ends, and wherever a range of the correct answer begins or ends
// when a grader reveals the correct answer. A link that is partly selected
// therefore stays one <a>, with the highlight inside the <a>.
//
// Example: the paragraph "Learners forget new words quickly.", where each
// word is a selectable span and the learner has selected "forget".
//
//   editable    [Learners] [forget ✓] [new] [words] [quickly].
//   read-only   Learners <mark>forget</mark> new words quickly.
//
// The examples in the comments below use the same paragraph:
//
//   text         "Learners forget new words quickly."
//   selectableSpans  0 "Learners" [0, 8)    1 "forget" [9, 15)   2 "new" [16, 19)
//                3 "words" [20, 25)     4 "quickly" [26, 33)
//
// The spaces and the full stop belong to no selectable span.

import React, { Fragment, type ReactNode } from 'react';
import { resolveContentPath } from '@/lib/content/contentPaths';
import type { AnswerRange } from './grading';
import {
  NO_CATEGORY, selectableSpanIndices, type InlineNode, type Passage, type SelectableSpanIndex,
  type TextBlock, type DisplayTextRange,
} from './model';
import { categoryOf, selectedRanges, type LearnerSelection, type SelectedRange } from './selection';
import { SelectableControl } from './_SelectableControl';

/**
 * An answer in two forms: the marks, and the ranges of the display text that
 * the marks cover. Marks answer "is selectable span 3 selected?"; ranges say
 * where to draw.
 *
 * With "Learners" selected:
 *   ranges  [{ from: 0, to: 0, start: 0, end: 8, text: 'Learners', category: '' }]
 */
interface SelectionWithRanges {
  selection: LearnerSelection;
  ranges: SelectedRange[];
}

export const withRanges = (passage: Passage, selection: LearnerSelection): SelectionWithRanges =>
  ({ selection, ranges: selectedRanges(passage, selection) });

/**
 * Example of `now` and `next`: "Learners" is selected, and the learner has
 * pressed on "words" and dragged to "quickly" without releasing yet.
 *   now.ranges   "Learners"
 *   next.ranges  "Learners", "words quickly"
 * The difference between `now` and `next` is drawn as the drag's preview.
 */
interface SelectableTextProps {
  passage: Passage;
  /**
   * selectableSlicesOf(passage). Must keep its identity between renders, or
   * every selectable span re-renders.
   */
  slices: SelectableSlices;
  /** The learner's stored answer. */
  now: SelectionWithRanges;
  /** The answer if the drag in progress were released now. With no drag, equal to `now`. */
  next: SelectionWithRanges;
  /**
   * The correct answer's ranges (grading.answerRanges), each with a role:
   * required, optional or decoy. Empty unless the correct answer is being shown.
   */
  answer: AnswerRange[];
  /** True for the editable drawing, false for the read-only drawing. */
  editable: boolean;
  /** Prefix for the DOM ids of category labels. Unique to one TextSelectionInput on the page. */
  id: string;
  /** Translates an i18n key. */
  t: (key: string, values?: Record<string, unknown>) => string;
  /**
   * Called when a checkbox is clicked. Must keep its identity between
   * renders, or every selectable span re-renders.
   */
  onToggle: (selectableSpanIndex: SelectableSpanIndex) => void;
}

// --- 1. The display text: one element for each text block ---

// An authored "#" becomes <h3>, since a display text sits in a page (<h1>)
// under a title (<h2>). "####" and anything deeper become <h6>.
const HEADINGS = ['h3', 'h4', 'h5', 'h6'] as const;

export function SelectableText(props: SelectableTextProps) {
  const { textBlocks } = props.passage;
  const elements: ReactNode[] = [];
  for (let i = 0; i < textBlocks.length; i++) {
    const textBlock = textBlocks[i];
    // Each text block gets dir="auto", so that a display text can mix
    // left-to-right and right-to-left paragraphs.
    if (textBlock.type === 'listItem') {
      // Gather `textBlock` and the list items that follow it, to draw them
      // together. The loop leaves `i` on the last of them.
      const items: ListItem[] = [textBlock];
      let next = textBlocks[i + 1];
      while (next?.type === 'listItem') {
        items.push(next);
        i++;
        next = textBlocks[i + 1];
      }
      elements.push(<Fragment key={i}>{drawLists(props, items)}</Fragment>);
    } else if (textBlock.type === 'heading') {
      const Heading = HEADINGS[Math.min(textBlock.level, HEADINGS.length) - 1];
      elements.push(<Heading key={i} dir="auto">{drawTextBlockContent(props, textBlock)}</Heading>);
    } else if (textBlock.type === 'blockquote') {
      elements.push(
        <blockquote key={i} dir="auto"><p>{drawTextBlockContent(props, textBlock)}</p></blockquote>,
      );
    } else {
      elements.push(<p key={i} dir="auto">{drawTextBlockContent(props, textBlock)}</p>);
    }
  }
  return <>{elements}</>;
}

type ListItem = Extract<TextBlock, { type: 'listItem' }>;

/**
 * A flat run of list items as nested lists. Items are grouped into a <ul> or
 * an <ol> while they stay bulleted or numbered. An item indented further than
 * the item above it goes in a list inside the item above it:
 *
 *   - a          <ul><li>a
 *     - b            <ul><li>b</li></ul></li>
 *   - c          <li>c</li></ul>
 */
function drawLists(props: SelectableTextProps, items: ListItem[]): ReactNode[] {
  const lists: ReactNode[] = [];
  let i = 0;
  while (i < items.length) {
    const { ordinal } = items[i];
    const entries: ReactNode[] = [];
    while (i < items.length && (items[i].ordinal === null) === (ordinal === null)) {
      const item = items[i++];
      const nested: ListItem[] = [];
      while (i < items.length && items[i].indent > item.indent) nested.push(items[i++]);
      entries.push(
        <li key={entries.length}>
          {drawTextBlockContent(props, item)}
          {drawLists(props, nested)}
        </li>,
      );
    }
    // dir on the list, not the item, so that markers are on the correct side.
    lists.push(ordinal === null
      ? <ul key={lists.length} dir="auto">{entries}</ul>
      : <ol key={lists.length} dir="auto" start={ordinal}>{entries}</ol>);
  }
  return lists;
}

// --- 2. The content of one text block: slices ---

/**
 * A slice of a text block. A slice is either one selectable span, or text that
 * is not drawn as a selectable span (`selectableSpanIndex: null`): in the editable
 * drawing, the text between two selectable spans; in the read-only drawing,
 * any text.
 */
interface TextSlice extends DisplayTextRange {
  selectableSpanIndex: SelectableSpanIndex | null;
}

function drawTextBlockContent(props: SelectableTextProps, textBlock: TextBlock): ReactNode {
  return props.editable
    ? drawEditableContent(props, textBlock)
    : drawReadOnlyContent(props, textBlock);
}

// Editable drawing. The slices depend only on the Passage object, so they are
// built once for each Passage object and not at every render.

function drawEditableContent(props: SelectableTextProps, textBlock: TextBlock): ReactNode {
  return props.slices.get(textBlock)!.map(slice => (
    // An image between two selectable spans is a slice with an empty range, so
    // `start` alone is not unique.
    <Fragment key={`${slice.start}-${slice.selectableSpanIndex}`}>
      {drawSlice(props, slice, slice.content)}
      {drawLinkArrows(props, slice.links)}
      {drawLabels(props, slice)}
    </Fragment>
  ));
}

/**
 * One slice in the editable drawing. `content` is the slice's text with its
 * inline markup already drawn.
 *
 * The example paragraph is ten slices: five selectable spans, the four spaces
 * between them, and the full stop.
 *   { start: 0, end: 8, selectableSpanIndex: 0, content: 'Learners', links: [] }
 *   { start: 8, end: 9, selectableSpanIndex: null, content: ' ', links: [] }
 *   ...
 *   { start: 33, end: 34, selectableSpanIndex: null, content: '.', links: [] }
 */
interface SelectableSlice extends TextSlice {
  content: ReactNode;
  /** Links whose text ends inside the slice. Their arrows are drawn after the slice. */
  links: Link[];
}

/** The slices of every text block of one Passage object. */
type SelectableSlices = Map<TextBlock, SelectableSlice[]>;

export const selectableSlicesOf = (passage: Passage): SelectableSlices =>
  new Map(passage.textBlocks.map(textBlock => [textBlock, cutAtSelectableSpans(passage, textBlock)]));

/**
 * A text block as alternating slices: the text before the first selectable
 * span, a selectable span, the text between, and so on. A slice with nothing
 * to show is dropped; a slice with no text may still hold an image.
 */
function cutAtSelectableSpans(
  { displayText, selectableSpans }: Passage, { display, children }: TextBlock,
): SelectableSlice[] {
  const links = linksIn(children);
  const slices: SelectableSlice[] = [];
  const add = (start: number, end: number, selectableSpanIndex: SelectableSpanIndex | null) => {
    const slice = { start, end, selectableSpanIndex };
    const content = drawInline(children, slice, {
      text: range => displayText.slice(range.start, range.end),
      link: (_, linked) => <span className="lo-text-selection__linked">{linked}</span>,
    });
    const endsHere = ({ display: { start, end } }: Link) =>
      takes(slice, { start: Math.max(start, end - 1), end });
    if (content) slices.push({ ...slice, content, links: links.filter(endsHere) });
  };
  let at = display.start;
  selectableSpanIndices(selectableSpans).forEach(selectableSpanIndex => {
    const { start, end } = selectableSpans[selectableSpanIndex];
    if (start < display.start || end > display.end) return;
    add(at, start, null);
    add(start, end, selectableSpanIndex);
    at = end;
  });
  add(at, display.end, null);
  return slices;
}

/** Editable drawing: an arrow link after linked text, since clicking the text itself selects it. */
function drawLinkArrows({ passage, t }: SelectableTextProps, links: Link[]): ReactNode {
  return links.map(({ href, display: { start, end } }) => (
    <a
      key={start}
      href={href}
      className="lo-text-selection__open"
      aria-label={t('openLink', { text: passage.displayText.slice(start, end) || href })}
    >
      ↗
    </a>
  ));
}

// Read-only drawing. The slices depend on the answer, so they are cut at every
// render.

function drawReadOnlyContent(props: SelectableTextProps, textBlock: TextBlock): ReactNode {
  const { passage: { displayText }, now, answer } = props;
  const links = linksIn(textBlock.children);
  const inLink = (range: DisplayTextRange) => links.some(({ display }) => covers(display, range));
  return drawInline(textBlock.children, { ...textBlock.display, selectableSpanIndex: null }, {
    // Inside a link, labels are held back and added after the <a>, so that a
    // category's name is not read out as part of the link text.
    text: range => cutAt(range, [...now.ranges, ...answer]).map(piece => (
      <Fragment key={piece.start}>
        {drawSlice(props, { ...piece, selectableSpanIndex: null }, displayText.slice(piece.start, piece.end))}
        {!inLink(piece) && drawLabels(props, piece)}
      </Fragment>
    )),
    link: ({ href, display }, content) => (
      <>
        <a href={href}>{content}</a>
        {drawLabels(props, display)}
      </>
    ),
  });
}

/**
 * Splits a range wherever one of `others` starts or ends inside the range.
 * Each resulting piece is then wholly inside or wholly outside every one of
 * `others`, so each piece can be drawn with one style.
 */
function cutAt({ start, end }: DisplayTextRange, others: DisplayTextRange[]): DisplayTextRange[] {
  const inside = others
    .flatMap(other => [other.start, other.end])
    .filter(edge => start < edge && edge < end);
  const edges = [...new Set([start, ...inside, end])].sort((a, b) => a - b);
  return edges.slice(1).map((edge, i) => ({ start: edges[i], end: edge }));
}

const covers = (outer: DisplayTextRange, inner: DisplayTextRange) =>
  outer.start <= inner.start && inner.end <= outer.end;

// One slice, in either drawing.

/**
 * Draws one slice: a selectable span as a checkbox, other text as plain or
 * highlighted text. Every range in `now`, `next` and `answer` must either
 * cover the slice completely or not touch the slice.
 */
function drawSlice(props: SelectableTextProps, slice: TextSlice, content: ReactNode): ReactNode {
  const { selectableSpanIndex } = slice;
  const look = lookOf(props, slice);
  const text = drawAnswerRole(props, slice, content);
  if (selectableSpanIndex === null) return drawHighlight(props, look, text);
  return (
    <SelectableControl
      selectableSpanIndex={selectableSpanIndex}
      selected={look.selected}
      tone={look.tone}
      preview={look.preview}
      describedBy={labelIdsOf(props, slice)}
      onToggle={props.onToggle}
    >
      {text}
    </SelectableControl>
  );
}

/** How one slice should look, given the answer and any drag in progress. */
interface Look {
  /** Whether the slice is selected in `next`, the answer that releasing the drag would give. */
  selected: boolean;
  /** The colour of the slice's category (toneOf). */
  tone: number;
  /** Set while a drag would change the slice: releasing would select or clear the slice. */
  preview?: 'select' | 'clear';
}

function lookOf({ passage, now, next }: SelectableTextProps, slice: TextSlice): Look {
  const { selectableSpanIndex } = slice;
  // The slice's category in an answer; null when the slice is not selected there.
  const categoryIn = ({ selection, ranges }: SelectionWithRanges) => (selectableSpanIndex === null
    ? ranges.find(selected => covers(selected, slice))?.category ?? null
    : categoryOf(passage, selection, selectableSpanIndex));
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

/**
 * Which highlight colour a category gets: its position in the declared list,
 * or 0 when the Passage object declares no categories. textselection.css has
 * four colours.
 */
export const toneOf = ({ categories }: Passage, category: string) =>
  Math.max(0, categories.indexOf(category));

/** Where a range of the correct answer covers the slice, wraps the content to style it by role. */
function drawAnswerRole(
  { answer }: SelectableTextProps, slice: TextSlice, content: ReactNode,
): ReactNode {
  const role = answer.find(range => covers(range, slice))?.role;
  if (!role) return content;
  return <span className="lo-text-selection__answer-text" data-role={role}>{content}</span>;
}

/** Text outside a checkbox: highlighted if selected, or if a drag is about to clear it. */
function drawHighlight({ editable }: SelectableTextProps, look: Look, content: ReactNode): ReactNode {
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

// The words after a slice: a category's name, or "also fine" / "not this" when
// the correct answer is shown.

/** i18n keys for the labels on optional and decoy text when the correct answer is shown. */
const ROLE_LABEL = { optional: 'answerOptional', decoy: 'answerDecoy' } as const;

/**
 * The labels for every selected range and every range of the correct answer
 * that ends inside `range`.
 *
 * A category label sits after its checkbox, not inside the checkbox's
 * <label>, so the category label describes the selectable span without
 * becoming part of the checkbox's name. Labels follow the stored answer
 * (`now`), not the drag preview: adding a label shifts the text after it, and
 * text must not move under a pointer that is dragging.
 *
 * When the correct answer is shown, optional and decoy text get a label.
 * Required text does not; _TextSelectionInput.tsx lists required text below
 * the display text instead.
 */
function drawLabels(props: SelectableTextProps, range: DisplayTextRange): ReactNode {
  const { passage, now, answer, t } = props;
  const endsHere = ({ end }: DisplayTextRange) => range.start < end && end <= range.end;
  return (
    <>
      {passage.categories.length > 0 && now.ranges.filter(endsHere).map(selected => (
        <span
          key={labelIdOf(props, selected)}
          id={labelIdOf(props, selected)}
          className="lo-text-selection__category"
          data-tone={toneOf(passage, selected.category)}
          dir="auto"
        >
          {selected.category}
        </span>
      ))}
      {answer.filter(endsHere).map(({ start, role }) => role !== 'required' && (
        <span key={start} className="lo-text-selection__category" data-role={role}>
          {t(ROLE_LABEL[role])}
        </span>
      ))}
    </>
  );
}

const labelIdOf = ({ passage, id }: SelectableTextProps, { start, category }: SelectedRange) =>
  `${id}-category-${start}-${toneOf(passage, category)}`;

/** The ids of a selectable span's category labels, for its checkbox's aria-describedby. */
function labelIdsOf(props: SelectableTextProps, selectable: DisplayTextRange): string | undefined {
  const { passage: { categories }, now } = props;
  if (!categories.length) return undefined;
  const ids = now.ranges
    .filter(selected => covers(selected, selectable))
    .map(selected => labelIdOf(props, selected));
  return ids.join(' ') || undefined;
}

// --- 3. The inline markup inside one slice ---

/** How to draw text and links, which differ between the editable and the read-only drawing. */
interface InlineDrawing {
  text: (range: DisplayTextRange) => ReactNode;
  link: (link: Link, content: ReactNode) => ReactNode;
}

/**
 * The portion of `nodes` that lies within `slice`, drawn. Null if no node
 * does. Markup that extends past the slice is cut at the slice's edge: for the
 * selectable span "words" in "*new words*", the result is <em>words</em>.
 */
function drawInline(
  nodes: InlineNode[], slice: TextSlice, drawing: InlineDrawing,
): ReactNode[] | null {
  const drawn = nodes.map((node, i) => {
    const content = drawInlineNode(node, slice, drawing);
    return content === null ? null : <Fragment key={i}>{content}</Fragment>;
  });
  return drawn.some(content => content !== null) ? drawn : null;
}

function drawInlineNode(node: InlineNode, slice: TextSlice, drawing: InlineDrawing): ReactNode {
  if (!('children' in node) && !takes(slice, node.display)) return null;
  const content = 'children' in node ? drawInline(node.children, slice, drawing) : null;
  const { start, end } = node.display;
  switch (node.type) {
    case 'text':
      if (start >= end) return null;
      return drawing.text({ start: Math.max(start, slice.start), end: Math.min(end, slice.end) });
    case 'break': return <br />;
    case 'cut': return null;
    // An image cannot be selected. An image's path is relative to the content
    // root, whichever file the authored source is in.
    // TODO(later): resolve a relative path, of an image or a link, against the
    // file that the path was authored in. Missing: where that file is. For the
    // OLX attribute src= the file is known only in authoring.loadPassage(), at
    // content load, which would have to resolve the path there (the provider's
    // resolveRelativePath) and keep the result in the syntax tree. A link's
    // href is passed on as written.
    case 'image':
      return <img src={resolveContentPath(node.src)!} alt={node.alt} draggable={false} />;
    case 'emphasis': return content && <em>{content}</em>;
    case 'strong': return content && <strong>{content}</strong>;
    case 'link': return content && isSafe(node.href) ? drawing.link(node, content) : content;
    case 'key': return content;
  }
}

/**
 * Whether a slice includes a node, given the node's range. For a node with
 * text: whether the slice and the node overlap. A node with no text, such as
 * an image, has an empty range; one that sits exactly at the edge of a
 * selectable span goes to the slice beside the selectable span, so that an
 * image is never inside a checkbox's label unless the image is strictly inside
 * the selectable span.
 */
function takes(slice: TextSlice, { start, end }: DisplayTextRange): boolean {
  if (start < end) return slice.start < end && start < slice.end;
  return slice.selectableSpanIndex === null
    ? slice.start <= start && start <= slice.end
    : slice.start < start && start < slice.end;
}

/** A link node of the syntax tree: its href and its range of the display text. */
type Link = Extract<InlineNode, { type: 'link' }>;

/** The safe links among `nodes`, at any depth. */
function linksIn(nodes: InlineNode[]): Link[] {
  return nodes.flatMap(node => {
    if (!('children' in node)) return [];
    return node.type === 'link' && isSafe(node.href) ? [node] : linksIn(node.children);
  });
}

/**
 * Whether an authored link may be shown as a link: http, https, mailto, or a
 * relative address. The href is parsed with URL, as a browser would parse it,
 * so disguised schemes such as "java\tscript:" are seen for what they are.
 */
function isSafe(href: string): boolean {
  try {
    const { protocol } = new URL(href, 'https://relative.invalid');
    return ['http:', 'https:', 'mailto:'].includes(protocol);
  } catch {
    return false;
  }
}
