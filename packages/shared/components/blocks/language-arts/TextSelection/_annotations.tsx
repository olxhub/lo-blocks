// packages/shared/components/blocks/language-arts/TextSelection/_annotations.tsx
//
// The content of a block of the passage, with the selection drawn on it.
//
//   _TextSelectionInput.tsx   state -> Annotations, at each render
//   contentOf(), here         Annotations and a block -> React nodes
//   _PassageView.tsx          puts them in the block's element
//
// No hooks and no state: the same Annotations give the same content. Mark view:
// a checkbox around each choice, which holds its markup. Read view: the markup,
// links included, around the highlights.

import React, { Fragment, type ReactNode } from 'react';
import type { AnswerRange } from './grading';
import { categoryOf, selectedRanges, type Marks, type SelectedRange } from './marks';
import { ChoiceControl } from './_ChoiceControl';
import { linksIn, overlaps, renderInline, type Link, type Part } from './_PassageView';
import { NO_CATEGORY, type Block, type Passage, type TextRange } from './types';

/** An answer, and the ranges displayed for it. */
interface Marked {
  marks: Marks;
  ranges: SelectedRange[];
}

export const markedOf = (passage: Passage, marks: Marks): Marked =>
  ({ marks, ranges: selectedRanges(passage, marks) });

/** Everything that the drawing depends on. */
export interface Annotations {
  passage: Passage;
  /** The learner's answer. */
  now: Marked;
  /** What a release of the drag would make it. Without a drag, the same as `now`. */
  next: Marked;
  /** What a shown answer marks (grading.answerRanges). Empty when it is not shown. */
  answer: AnswerRange[];
  /** Whether the Mark view is drawn, in which each choice is a checkbox. */
  inMarkView: boolean;
  /** Starts the ids of the category labels; unique to the block on the page. */
  id: string;
  t: (key: string, values?: Record<string, unknown>) => string;
  /** The same function at every render, or every choice would render again. */
  onToggle: (choiceIndex: number) => void;
}

/**
 * The index of the category, and 0 when none are declared. textselection.css
 * has four colours.
 */
export const toneOf = ({ categories }: Passage, category: string) =>
  Math.max(0, categories.indexOf(category));

export function contentOf(annotations: Annotations, block: Block): ReactNode {
  return annotations.inMarkView
    ? markViewContent(annotations, block)
    : readViewContent(annotations, block);
}

// --- Ranges ---

const covers = (outer: TextRange, inner: TextRange) =>
  outer.start <= inner.start && inner.end <= outer.end;

const endsIn = (range: TextRange) => ({ end }: TextRange) =>
  range.start < end && end <= range.end;

/** A range cut at every edge of the others, so that each part is styled once. */
function cutAt({ start, end }: TextRange, others: TextRange[]): TextRange[] {
  const inside = others
    .flatMap(other => [other.start, other.end])
    .filter(edge => start < edge && edge < end);
  const edges = [...new Set([start, ...inside, end])].sort((a, b) => a - b);
  return edges.slice(1).map((edge, i) => ({ start: edges[i], end: edge }));
}

// --- The two views ---

function markViewContent(annotations: Annotations, block: Block): ReactNode {
  return partsOf(annotations.passage, block).map(({ content, ...part }) =>
    annotated(annotations, part, content, part));
}

function readViewContent(annotations: Annotations, block: Block): ReactNode {
  const { passage: { text }, now, answer } = annotations;
  const links = linksIn(block.children);
  const inLink = (range: TextRange) => links.some(({ display }) => covers(display, range));
  return renderInline(block.children, { ...block.display, choiceIndex: null }, {
    // A category is not part of a link's name: its label follows the link.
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

// --- Mark view: the parts of a block ---

interface MarkPart extends Part {
  content: ReactNode;
  /** Those that end here. */
  links: Link[];
}

// Built once per passage, so that a memoized choice gets the same content at
// each render.
const partsByPassage = new WeakMap<Passage, Map<Block, MarkPart[]>>();

function partsOf(passage: Passage, block: Block): MarkPart[] {
  let byBlock = partsByPassage.get(passage);
  if (!byBlock) {
    byBlock = new Map(passage.blocks.map(each => [each, buildParts(passage, each)]));
    partsByPassage.set(passage, byBlock);
  }
  return byBlock.get(block)!;
}

/** The choices in a block, and the gaps around them, which may hold only an image. */
function buildParts({ text, choices }: Passage, { display, children }: Block): MarkPart[] {
  const links = linksIn(children);
  const parts: MarkPart[] = [];
  const add = (start: number, end: number, choiceIndex: number | null) => {
    const part = { start, end, choiceIndex };
    const content = renderInline(children, part, {
      text: range => text.slice(range.start, range.end),
      link: (_, linked) => <span className="lo-text-selection__linked">{linked}</span>,
    });
    const endsHere = ({ display: { start, end } }: Link) =>
      overlaps(part, { start: Math.max(start, end - 1), end });
    if (content) parts.push({ ...part, content, links: links.filter(endsHere) });
  };
  let at = display.start;
  choices.forEach(({ start, end }, choiceIndex) => {
    if (start < display.start || end > display.end) return;
    add(at, start, null);
    add(start, end, choiceIndex);
    at = end;
  });
  add(at, display.end, null);
  return parts;
}

// --- Annotation ---

interface AnnotationOptions {
  /** The choice that the range is, if it is one. */
  choiceIndex?: number | null;
  /** Links to open, shown after the range. */
  links?: Link[];
  /** Whether the labels of the categories and roles that end in the range follow it. */
  labels?: boolean;
}

/**
 * The one place a highlight is drawn, in either view. `range` is a choice
 * (then a checkbox), or text that no selection or answer covers only partly.
 */
function annotated(
  annotations: Annotations,
  range: TextRange,
  content: ReactNode,
  { choiceIndex = null, links = [], labels = true }: AnnotationOptions = {},
): ReactNode {
  const { passage, now, next, answer, inMarkView, t, onToggle } = annotations;
  // Null is unselected.
  const categoryIn = ({ marks, ranges }: Marked) => (choiceIndex === null
    ? ranges.find(selected => covers(selected, range))?.category ?? null
    : categoryOf(passage, marks, choiceIndex));
  const categoryNow = categoryIn(now);
  const categoryNext = categoryIn(next);
  const tone = toneOf(passage, categoryNext ?? categoryNow ?? NO_CATEGORY);
  const change = changeOf(categoryNow, categoryNext);

  const role = answer.find(marked => covers(marked, range))?.role;
  const inner = role
    ? <span className="lo-text-selection__answer-text" data-role={role}>{content}</span>
    : content;

  let highlighted = inner;
  if (choiceIndex !== null) {
    highlighted = (
      <ChoiceControl
        choiceIndex={choiceIndex}
        selected={categoryNext !== null}
        tone={tone}
        preview={change}
        describedBy={labelIdsOf(annotations, range)}
        onToggle={onToggle}
      >
        {inner}
      </ChoiceControl>
    );
  } else if (categoryNow !== null || categoryNext !== null) {
    const Highlight = inMarkView ? 'span' : 'mark';
    highlighted = (
      <Highlight
        className={categoryNext === null ? undefined : 'lo-text-selection__selected'}
        data-tone={tone}
        data-preview={change}
      >
        {inner}
      </Highlight>
    );
  }
  return (
    <Fragment key={`${range.start}-${choiceIndex}`}>
      {highlighted}
      {/* Linked text is there to be selected, so what opens a link is beside it. */}
      {links.map(({ href, display: { start, end } }) => (
        <a
          key={start}
          href={href}
          className="lo-text-selection__open"
          aria-label={t('openLink', { text: passage.text.slice(start, end) || href })}
        >
          ↗
        </a>
      ))}
      {labels && labelsAfter(annotations, range)}
    </Fragment>
  );
}

/** What a release of the drag would do to text in these categories, if anything. */
function changeOf(now: string | null, next: string | null): 'select' | 'clear' | undefined {
  if (now === next) return undefined;
  return next === null ? 'clear' : 'select';
}

// --- Labels ---

/** i18n keys of the words that name a role beside its text. */
const ROLE_LABEL = { optional: 'answerOptional', decoy: 'answerDecoy' } as const;

const labelIdOf = ({ passage, id }: Annotations, { start, category }: SelectedRange) =>
  `${id}-category-${start}-${toneOf(passage, category)}`;

/** For aria-describedby: the labels of the categories that a choice is in. */
function labelIdsOf(annotations: Annotations, choice: TextRange): string | undefined {
  const { passage: { categories }, now } = annotations;
  if (!categories.length) return undefined;
  const ids = now.ranges
    .filter(selected => covers(selected, choice))
    .map(selected => labelIdOf(annotations, selected));
  return ids.join(' ') || undefined;
}

/**
 * Categories in words, after the range they end in. Outside the label, as they
 * are not the choice's name. From what is selected, not the preview: a label
 * moves the text after it, which must not happen under a dragging pointer.
 *
 * With the answer, optional and decoy text is named too: the correct answer is
 * listed below the passage.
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
