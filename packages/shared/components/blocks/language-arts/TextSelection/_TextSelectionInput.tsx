// packages/shared/components/blocks/language-arts/TextSelection/_TextSelectionInput.tsx
//
// A passage to select from, in two presentations. Mark: each choice is a native
// checkbox inside ordinary headings, paragraphs and lists. Read: plain prose
// with the selections shown; also used when read-only and with the answer.
//
// The change event of a checkbox is the path for a click, a tap, the keyboard and
// assistive technology; useGesture.ts is the path for a drag.
//
// Not yet tested with any screen reader.

'use client';

import React, { Fragment, useCallback, useId, useRef, type MouseEvent, type ReactNode } from 'react';
import RenderMarkdown from '@/components/common/RenderMarkdown';
import { useBlockTranslation } from '@/lib/i18n/blockI18n';
import { useInputReadOnly } from '@/lib/player/inputInteraction';
import { useGraderAnswer } from '@/lib/player/useGraderAnswer';
import { updateField, useFieldState, useValue } from '@/lib/state';
import type { RuntimeProps } from '@/lib/types';
import { DisplayError } from '@/lib/util/debug';
import { addressOf } from './address';
import { activityOf } from './authoring';
import { categoryOf, count, isSelected, ranges, setRange, type Marks } from './marks';
import { Choice, type ChoiceLayout } from './_Choice';
import { Radios, SelectionList } from './_Controls';
import { Passage, type Part } from './_Passage';
import type { Passage as PassageModel, Span } from './types';
import { useGesture } from './useGesture';
import { useMarks } from './useMarks';

/** A selection as displayed. `category` is "" when none are declared. */
interface Shown extends Span {
  category: string;
}

const shownIn = (passage: PassageModel, marks: Marks): Shown[] =>
  ranges(passage, marks).map(({ offset, length, category = '' }) => ({ start: offset, end: offset + length, category }));

const covers = (outer: Span, inner: Span) => outer.start <= inner.start && inner.end <= outer.end;

/** The spans cut where they overlap, so that each part is styled once. */
function disjoint(spans: Span[]): Span[] {
  const edges = [...new Set(spans.flatMap(({ start, end }) => [start, end]))].sort((a, b) => a - b);
  return edges.slice(1)
    .map((end, i) => ({ start: edges[i], end }))
    .filter(part => spans.some(span => covers(span, part)));
}

/** What the author requires; `category` is "" where any would do. */
function answerOf(passage: PassageModel): Shown[] {
  const { key, pieces, choices, categories } = passage;
  const categoryFor = ({ start, end }: Span) => key.find(({ role, category, first, last }) =>
    role === 'required' && category && pieces[first].start < end && start < pieces[last].end)?.category ?? '';
  const marks = choices.reduce<Marks>((all, choice, i) => (choice.role === 'required'
    ? setRange(passage, all, i, i, categoryFor(choice) || (categories[0] ?? ''))
    : all), new Set());
  return shownIn(passage, marks).map(span => ({ ...span, category: categoryFor(span) }));
}

// A long URL is one word, but has to wrap.
const LONGEST_UNWRAPPED = 30;

function layoutOf({ start, end, hasLink }: Part, text: string): ChoiceLayout {
  if (hasLink) return 'linked';
  return /\s/.test(text.slice(start, end)) || end - start > LONGEST_UNWRAPPED ? 'wrapping' : 'word';
}

export default function TextSelectionInput(props: RuntimeProps) {
  const { fields, target } = props;
  const { value: targetText, error } = useValue(props, { target: target ?? null, fallback: '' });
  const { prompt, passage } = activityOf(props, targetText);
  const { text, categories } = passage;
  const { t } = useBlockTranslation(props);
  const id = useId();

  const { marks, edit } = useMarks(props, passage);
  const [storedCategory, setActiveCategory] = useFieldState(props, fields.activeCategory, null);
  const active = categories.includes(storedCategory) ? storedCategory : categories[0] ?? '';
  const [mode, setMode] = useFieldState(props, fields.mode, 'mark');

  const readOnly = useInputReadOnly(props) || props.readonly;
  // The platform takes an input's target= to be its grader. Here it is the passage.
  const { showAnswer } = useGraderAnswer({ ...props, target: undefined });
  const canMark = !readOnly && !showAnswer;
  const marking = canMark && mode !== 'read';

  const valueFor = (choice: number) => (isSelected(marks, choice) ? null : active);
  const { gesture: preview, containerProps } = useGesture({
    passage,
    enabled: marking,
    valueFor,
    setAnchor: choice => updateField(props, fields.gestureAnchor,
      choice === null ? null : addressOf(passage, passage.choices[choice])),
    commit: edit,
  });

  // The same function at every render, or every choice would render again.
  const toggle = useRef<(choice: number) => void>(null!);
  toggle.current = choice => edit(choice, choice, valueFor(choice));
  const onToggle = useCallback((choice: number) => toggle.current(choice), []);

  if (error) return <DisplayError props={props} title="TextSelectionInput" message={error} />;

  const selections = shownIn(passage, marks);
  const toneOf = (category: string) => Math.max(0, categories.indexOf(category));

  // Categories in words. Outside the label, as they are not the choice's name.
  // From what is selected, not the preview: a tag moves the text after it,
  // which must not happen under a dragging pointer.
  const tagId = ({ start, category }: Shown) => `${id}-tag-${start}-${toneOf(category)}`;
  const tagsAfter = ({ end, index }: Part): ReactNode => (index === null || !categories.length ? null
    : selections.filter(selection => selection.end === end).map(selection => (
      <Fragment key={selection.category}>
        {' '}
        <span id={tagId(selection)} className="lo-text-selection__tag" data-tone={toneOf(selection.category)} dir="auto">
          {selection.category}
        </span>
      </Fragment>
    )));

  const previewed = preview ? setRange(passage, marks, preview.from, preview.to, preview.value) : marks;
  const highlights = preview ? shownIn(passage, previewed) : selections;

  const renderChoice = (part: Part) => {
    const { index, content } = part;
    if (index === null) {
      // Between neighbouring words that are one selection.
      const highlight = highlights.find(span => covers(span, part));
      return highlight
        ? <span className="lo-text-selection--selected" data-tone={toneOf(highlight.category)}>{content}</span>
        : content;
    }
    const category = categoryOf(passage, previewed, index);
    return (
      <>
        <Choice
          index={index}
          id={`${id}-${index}`}
          layout={layoutOf(part, text)}
          selected={category !== null}
          tone={toneOf(category ?? '')}
          describedBy={(categories.length && selections.filter(span => covers(span, part)).map(tagId).join(' ')) || undefined}
          onToggle={onToggle}
        >
          {content}
        </Choice>
        {tagsAfter(part)}
      </>
    );
  };

  const answer = showAnswer ? answerOf(passage) : [];
  const renderProse = (part: Part) => {
    const selection = part.index === null ? undefined : selections.find(span => covers(span, part));
    const isAnswer = answer.some(span => covers(span, part));
    const content = isAnswer ? <span className="lo-text-selection--answer">{part.content}</span> : part.content;
    return (
      <>
        {selection
          ? <mark className="lo-text-selection--selected" data-tone={toneOf(selection.category)}>{content}</mark>
          : content}
        {tagsAfter(part)}
      </>
    );
  };

  const changeCategory = (item: number, category: string | null) => {
    const { start, end } = selections[item];
    edit(
      passage.choices.findIndex(choice => choice.start === start),
      passage.choices.findIndex(choice => choice.end === end),
      category,
    );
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
      {canMark && (
        <div className="lo-text-selection__controls">
          <Radios
            legend={t('mode')}
            options={[{ value: 'read', label: t('read') }, { value: 'mark', label: t('mark') }]}
            value={marking ? 'mark' : 'read'}
            onChange={setMode}
          />
          {marking && categories.length > 0 && (
            <Radios
              legend={t('markAs')}
              options={categories.map((name, tone) => ({ value: name, label: name, tone }))}
              value={active}
              onChange={setActiveCategory}
            />
          )}
        </div>
      )}
      {marking && <a href={`#${id}-end`} onClick={skip} className="lo-text-selection__skip">{t('skipPassage')}</a>}
      <div
        {...containerProps}
        role="group"
        aria-labelledby={prompt ? `${id}-prompt` : undefined}
        aria-label={prompt ? undefined : t('passage')}
        className={`lo-text-selection__passage rendered-markdown${marking ? ' lo-text-selection__passage--marking' : ''}`}
      >
        {marking
          // By text: a word that is replaced under the pointer must take the click with it.
          ? <Passage key={text} passage={passage} spans={passage.choices} renderPart={renderChoice} />
          : <Passage passage={passage} spans={disjoint([...selections, ...answer])} renderPart={renderProse} />}
      </div>
      {marking && <div id={`${id}-end`} tabIndex={-1} />}
      {canMark && <div role="status" className="lo-text-selection__status">{t('numberSelected', { number: count(marks) })}</div>}
      {marking && categories.length > 0 && (
        <SelectionList
          items={selections.map(({ start, end, category }) => ({ text: text.slice(start, end), category }))}
          categories={categories}
          t={t}
          onChange={changeCategory}
        />
      )}
      {answer.length > 0 && (
        <div className="lo-text-selection__answer">
          {t('correctAnswer')}
          <ul>
            {answer.map(({ start, end, category }) => (
              <li key={start} dir="auto">
                {text.slice(start, end)}
                {category && <>{' '}<span className="lo-text-selection__tag" data-tone={toneOf(category)} dir="auto">{category}</span></>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
