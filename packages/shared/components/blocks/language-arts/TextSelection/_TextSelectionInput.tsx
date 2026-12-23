// packages/shared/components/blocks/language-arts/TextSelection/_TextSelectionInput.tsx
//
// A passage to select from, in two views. Mark: each choice is a native
// checkbox inside ordinary headings, paragraphs and lists. Read: plain prose
// with the selections shown; also used when read-only and with the answer.
//
// The change event of a checkbox is the path for a click, a tap, the keyboard and
// assistive technology; useGesture.ts is the path for a drag. Both end in
// marks.setRange, through useMarks.ts.
//
// TODO(later): test with screen readers. None has been tried.

'use client';

import React, { Fragment, useCallback, useId, useLayoutEffect, useMemo, useRef, type MouseEvent, type ReactNode } from 'react';
import RenderMarkdown from '@/components/common/RenderMarkdown';
import { useBlockTranslation } from '@/lib/i18n/blockI18n';
import { useInputReadOnly } from '@/lib/player/inputInteraction';
import { useGraderAnswer } from '@/lib/player/useGraderAnswer';
import { updateField, useFieldState, useValue } from '@/lib/state';
import type { RuntimeProps } from '@/lib/types';
import { DisplayError } from '@/lib/util/debug';
import { addressOf } from './address';
import { activityOf } from './authoring';
import { categoryOf, countSelected, isSelected, selectedRanges, setRange, type Marks } from './marks';
import { ChoiceControl } from './_ChoiceControl';
import { Radios, SelectionList } from './_Controls';
import { linksIn, overlaps, PassageView, renderInline, type Link, type Part } from './_PassageView';
import { NO_CATEGORY, type Block, type Passage, type TextRange } from './types';
import { useGesture } from './useGesture';
import { useMarks } from './useMarks';

/** A range of the display text to show as selected, or as the answer. */
interface Shown extends TextRange {
  category: string;
}

/** One for each selection that marks.encode() would store. Each starts where a choice starts and ends where one ends. */
const shownIn = (passage: Passage, marks: Marks): Shown[] =>
  selectedRanges(passage, marks).map(({ offset, length, category = NO_CATEGORY }) =>
    ({ start: offset, end: offset + length, category }));

const covers = (outer: TextRange, inner: TextRange) => outer.start <= inner.start && inner.end <= outer.end;

/** A range cut at every edge of the others, so that each part is styled once. */
function cutAt({ start, end }: TextRange, others: TextRange[]): TextRange[] {
  const inside = others.flatMap(other => [other.start, other.end]).filter(edge => start < edge && edge < end);
  const edges = [...new Set([start, ...inside, end])].sort((a, b) => a - b);
  return edges.slice(1).map((edge, i) => ({ start: edges[i], end: edge }));
}

interface MarkPart extends Part {
  content: ReactNode;
  /** Those that end here. */
  links: Link[];
}

/** For the Mark view: the choices in a block, and the gaps around them, which may hold only an image. */
function partsOf({ text, choices }: Passage, { display, children }: Block): MarkPart[] {
  const links = linksIn(children);
  const parts: MarkPart[] = [];
  const add = (start: number, end: number, choiceIndex: number | null) => {
    const part = { start, end, choiceIndex };
    const content = renderInline(children, part, {
      text: range => text.slice(range.start, range.end),
      link: (_, linked) => <span className="lo-text-selection__linked">{linked}</span>,
    });
    const endsHere = ({ display: { start, end } }: Link) => overlaps(part, { start: Math.max(start, end - 1), end });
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

/**
 * What the author requires; `category` is NO_CATEGORY where any would do.
 *
 * Grouped as a learner's selections are: every required choice is marked, in
 * its category or, where it has none, in any declared one as a placeholder;
 * then each range gets the category that the key requires.
 */
function answerOf(passage: Passage): Shown[] {
  const { key, pieces, choices, categories } = passage;
  const categoryFor = ({ start, end }: TextRange) => key.find(({ role, category, first, last }) =>
    role === 'required' && category && pieces[first].start < end && start < pieces[last].end)?.category ?? NO_CATEGORY;
  const marks = choices.reduce<Marks>((all, choice, choiceIndex) => (choice.role === 'required'
    ? setRange(passage, all, choiceIndex, choiceIndex, categoryFor(choice) || (categories[0] ?? NO_CATEGORY))
    : all), new Set());
  return shownIn(passage, marks).map(range => ({ ...range, category: categoryFor(range) }));
}

/** The sides on which the highlight `whole` goes on beyond `part`: there the two are drawn as one shape. */
const joinsOf = (whole: TextRange | undefined, part: TextRange) =>
  [whole && whole.start < part.start && 'before', whole && part.end < whole.end && 'after'].filter(Boolean).join(' ') || undefined;

/** During a drag: what release would do to text whose category is `now` and would be `next`; null is unselected. */
const previewOf = (now: string | null, next: string | null) =>
  (now === next ? undefined : next === null ? 'clear' : 'select');

export default function TextSelectionInput(props: RuntimeProps) {
  const { fields, target } = props;
  const { value: targetText, error } = useValue(props, { target: target ?? null, fallback: '' });
  const { prompt, passage } = activityOf(props, targetText);
  const { text, categories } = passage;
  const { t } = useBlockTranslation(props);
  const id = useId();

  const { marks, edit } = useMarks(props, passage);
  const [storedCategory, setActiveCategory] = useFieldState(props, fields.activeCategory, null);
  const activeCategory = categories.includes(storedCategory) ? storedCategory : categories[0] ?? NO_CATEGORY;
  const [view, setView] = useFieldState(props, fields.view, 'mark');

  const readOnly = useInputReadOnly(props) || props.readonly;
  // HACK: the platform takes an input's target= to be its grader. Here it is
  // the passage, so it is hidden from the lookup.
  const { showAnswer } = useGraderAnswer({ ...props, target: undefined });
  // END HACK
  // Can the answer be changed at all, and is it being changed now?
  const canEdit = !readOnly && !showAnswer;
  const inMarkView = canEdit && view !== 'read';

  // A press toggles: it clears a choice that is selected in any category, and
  // otherwise selects it in the active one.
  const categoryOnPress = (choiceIndex: number) => (isSelected(marks, choiceIndex) ? null : activeCategory);
  const { gesture: preview, containerProps } = useGesture({
    passage,
    enabled: inMarkView,
    categoryOnPress,
    setAnchor: choiceIndex => updateField(props, fields.gestureAnchor,
      choiceIndex === null ? null : addressOf(passage, passage.choices[choiceIndex])),
    commit: edit,
  });

  // The same function at every render, or every choice would render again.
  const toggle = useRef<(choiceIndex: number) => void>(null!);
  // Not during render, which React may abandon.
  useLayoutEffect(() => {
    toggle.current = choiceIndex => edit(choiceIndex, choiceIndex, categoryOnPress(choiceIndex));
  });
  const onToggle = useCallback((choiceIndex: number) => toggle.current(choiceIndex), []);

  // Kept, so that a memoized choice gets the same content at each render.
  const parts = useMemo(() => new Map(passage.blocks.map(block => [block, partsOf(passage, block)])), [passage]);

  if (error) return <DisplayError props={props} title="TextSelectionInput" message={error} />;

  const shown = shownIn(passage, marks);
  // The index of the category, and 0 when none are declared. textselection.css has four colours.
  const toneOf = (category: string) => Math.max(0, categories.indexOf(category));

  // Categories in words. Outside the label, as they are not the choice's name.
  // From what is selected, not the preview: a label moves the text after it,
  // which must not happen under a dragging pointer.
  const categoryLabelId = ({ start, category }: Shown) => `${id}-category-${start}-${toneOf(category)}`;
  const categoryLabelsAfter = (range: TextRange): ReactNode => (!categories.length ? null
    : shown.filter(({ end }) => range.start < end && end <= range.end).map(selected => (
      <span
        key={categoryLabelId(selected)}
        id={categoryLabelId(selected)}
        className="lo-text-selection__category"
        data-tone={toneOf(selected.category)}
        dir="auto"
      >
        {selected.category}
      </span>
    )));

  const previewed = preview ? setRange(passage, marks, preview.from, preview.to, preview.category) : marks;
  const highlights = preview ? shownIn(passage, previewed) : shown;

  const renderPart = (part: MarkPart) => {
    const { choiceIndex, content } = part;
    if (choiceIndex === null) {
      // Between neighbouring words that are one selection.
      const now = shown.find(range => covers(range, part))?.category ?? null;
      const next = highlights.find(range => covers(range, part))?.category ?? null;
      if (now === null && next === null) return content;
      return (
        <span
          className={`lo-text-selection__between${next === null ? '' : ' lo-text-selection__selected'}`}
          data-tone={toneOf(next ?? now!)}
          data-preview={previewOf(now, next)}
          data-joins={next === null ? undefined : 'before after'}
        >
          {content}
        </span>
      );
    }
    const now = categoryOf(passage, marks, choiceIndex);
    const next = categoryOf(passage, previewed, choiceIndex);
    return (
      <ChoiceControl
        choiceIndex={choiceIndex}
        selected={next !== null}
        tone={toneOf(next ?? now ?? NO_CATEGORY)}
        preview={previewOf(now, next)}
        joins={joinsOf(highlights.find(range => covers(range, part)), part)}
        describedBy={(categories.length && shown.filter(range => covers(range, part)).map(categoryLabelId).join(' ')) || undefined}
        onToggle={onToggle}
      >
        {content}
      </ChoiceControl>
    );
  };

  // Linked text is there to be selected, so what opens a link is beside it.
  const markViewContent = (block: Block) => parts.get(block)!.map(part => (
    <Fragment key={`${part.start}-${part.choiceIndex}`}>
      {renderPart(part)}
      {part.links.map(({ href, display: { start, end } }) => (
        <a key={start} href={href} className="lo-text-selection__open" aria-label={t('openLink', { text: text.slice(start, end) || href })}>↗</a>
      ))}
      {part.choiceIndex !== null && categoryLabelsAfter(part)}
    </Fragment>
  ));

  const answer = showAnswer ? answerOf(passage) : [];
  const readViewContent = (block: Block) => {
    const links = linksIn(block.children);
    const renderText = (part: TextRange) => {
      const selected = shown.find(range => covers(range, part));
      const plain = text.slice(part.start, part.end);
      const content = answer.some(range => covers(range, part))
        ? <span className="lo-text-selection__answer-text">{plain}</span> : plain;
      return (
        <Fragment key={part.start}>
          {selected
            ? <mark className="lo-text-selection__selected" data-tone={toneOf(selected.category)} data-joins={joinsOf(selected, part)}>{content}</mark>
            : content}
          {/* A category is not part of a link's name. */}
          {!links.some(({ display }) => covers(display, part)) && categoryLabelsAfter(part)}
        </Fragment>
      );
    };
    // The whole block is one part that is not a choice.
    return renderInline(block.children, { ...block.display, choiceIndex: null }, {
      text: range => cutAt(range, [...shown, ...answer]).map(renderText),
      link: ({ href, display }, content) => <><a href={href}>{content}</a>{categoryLabelsAfter(display)}</>,
    });
  };

  // Not left to the link: the URL's fragment belongs to the application.
  const skip = (event: MouseEvent) => {
    event.preventDefault();
    document.getElementById(`${id}-end`)!.focus();
  };

  return (
    <div className="lo-text-selection">
      {prompt && (
        <div id={`${id}-prompt`} dir="auto">
          <RenderMarkdown ns={props.runtime.ns}>{prompt}</RenderMarkdown>
        </div>
      )}
      {canEdit && (
        <div className="lo-text-selection__controls">
          <Radios
            legend={t('view')}
            options={[{ value: 'read', label: t('read') }, { value: 'mark', label: t('mark') }]}
            value={inMarkView ? 'mark' : 'read'}
            onChange={setView}
          />
          {inMarkView && categories.length > 0 && (
            <Radios
              legend={t('markAs')}
              options={categories.map((name, tone) => ({ value: name, label: name, tone }))}
              value={activeCategory}
              onChange={setActiveCategory}
            />
          )}
        </div>
      )}
      {inMarkView && <a href={`#${id}-end`} onClick={skip} className="lo-text-selection__skip">{t('skipPassage')}</a>}
      <div
        {...containerProps}
        role="group"
        aria-labelledby={prompt ? `${id}-prompt` : undefined}
        aria-label={prompt ? undefined : t('passage')}
        className={`lo-text-selection__passage rendered-markdown${inMarkView ? ' lo-text-selection__passage--mark-view' : ''}`}
      >
        {inMarkView
          // By text: a word that is replaced under the pointer must take the click with it.
          ? <PassageView key={text} passage={passage} contentOf={markViewContent} />
          : <PassageView passage={passage} contentOf={readViewContent} />}
      </div>
      {inMarkView && <div id={`${id}-end`} tabIndex={-1} />}
      {canEdit && <div role="status" className="lo-text-selection__status">{t('numberSelected', { number: countSelected(marks) })}</div>}
      {inMarkView && categories.length > 0 && (
        <SelectionList
          // Back from display ranges to choice indices: see shownIn.
          items={shown.map(({ start, end, category }) => ({
            first: passage.choices.findIndex(choice => choice.start === start),
            last: passage.choices.findIndex(choice => choice.end === end),
            text: text.slice(start, end),
            category,
          }))}
          categories={categories}
          t={t}
          onChange={edit}
        />
      )}
      {answer.length > 0 && (
        <div className="lo-text-selection__answer">
          {t('correctAnswer')}
          <ul>
            {answer.map(({ start, end, category }) => (
              <li key={start} dir="auto">
                {text.slice(start, end)}
                {category && <>{' '}<span className="lo-text-selection__category" data-tone={toneOf(category)} dir="auto">{category}</span></>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
