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

import React, { Fragment, useCallback, useId, useMemo, useRef, type MouseEvent, type ReactNode } from 'react';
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
import { Choice } from './_Choice';
import { Radios, SelectionList } from './_Controls';
import { linksIn, overlaps, Passage, renderInline, type Link, type Part } from './_Passage';
import type { Block, Passage as PassageModel, Span } from './types';
import { useGesture } from './useGesture';
import { useMarks } from './useMarks';

/** A selection as displayed. `category` is "" when none are declared. */
interface Shown extends Span {
  category: string;
}

const shownIn = (passage: PassageModel, marks: Marks): Shown[] =>
  ranges(passage, marks).map(({ offset, length, category = '' }) => ({ start: offset, end: offset + length, category }));

const covers = (outer: Span, inner: Span) => outer.start <= inner.start && inner.end <= outer.end;

/** A span cut at every edge of the others, so that each part is styled once. */
function cutAt({ start, end }: Span, others: Span[]): Span[] {
  const inside = others.flatMap(other => [other.start, other.end]).filter(edge => start < edge && edge < end);
  const edges = [...new Set([start, ...inside, end])].sort((a, b) => a - b);
  return edges.slice(1).map((edge, i) => ({ start: edges[i], end: edge }));
}

interface MarkPart extends Part {
  content: ReactNode;
  /** Those that end here. */
  links: Link[];
}

/** The choices in a block, and the gaps around them, which may hold only an image. */
function partsOf({ text, choices }: PassageModel, { display, children }: Block): MarkPart[] {
  const links = linksIn(children);
  const parts: MarkPart[] = [];
  const add = (start: number, end: number, index: number | null) => {
    const part = { start, end, index };
    const content = renderInline(children, part, {
      text: span => text.slice(span.start, span.end),
      link: (_, linked) => <span className="lo-text-selection__linked">{linked}</span>,
    });
    const endsHere = ({ display: { start, end } }: Link) => overlaps(part, { start: Math.max(start, end - 1), end });
    if (content) parts.push({ ...part, content, links: links.filter(endsHere) });
  };
  let at = display.start;
  choices.forEach(({ start, end }, index) => {
    if (start < display.start || end > display.end) return;
    add(at, start, null);
    add(start, end, index);
    at = end;
  });
  add(at, display.end, null);
  return parts;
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

/** The sides on which the highlight `whole` goes on beyond `part`: there the two are drawn as one shape. */
const joinsOf = (whole: Span | undefined, part: Span) =>
  [whole && whole.start < part.start && 'before', whole && part.end < whole.end && 'after'].filter(Boolean).join(' ') || undefined;

/** During a drag: what release would do to text that is in `now` and would be in `next`. */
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

  // Kept, so that a memoized choice gets the same content at each render.
  const parts = useMemo(() => new Map(passage.blocks.map(block => [block, partsOf(passage, block)])), [passage]);

  if (error) return <DisplayError props={props} title="TextSelectionInput" message={error} />;

  const selections = shownIn(passage, marks);
  const toneOf = (category: string) => Math.max(0, categories.indexOf(category));

  // Categories in words. Outside the label, as they are not the choice's name.
  // From what is selected, not the preview: a tag moves the text after it,
  // which must not happen under a dragging pointer.
  const tagId = ({ start, category }: Shown) => `${id}-tag-${start}-${toneOf(category)}`;
  const tagsAfter = (span: Span): ReactNode => (!categories.length ? null
    : selections.filter(({ end }) => span.start < end && end <= span.end).map(selection => (
      <span key={tagId(selection)} id={tagId(selection)} className="lo-text-selection__tag" data-tone={toneOf(selection.category)} dir="auto">
        {selection.category}
      </span>
    )));

  const previewed = preview ? setRange(passage, marks, preview.from, preview.to, preview.value) : marks;
  const highlights = preview ? shownIn(passage, previewed) : selections;

  const renderPart = (part: MarkPart) => {
    const { index, content } = part;
    if (index === null) {
      // Between neighbouring words that are one selection.
      const now = selections.find(span => covers(span, part))?.category ?? null;
      const next = highlights.find(span => covers(span, part))?.category ?? null;
      if (now === null && next === null) return content;
      return (
        <span
          className={`lo-text-selection__between${next === null ? '' : ' lo-text-selection--selected'}`}
          data-tone={toneOf(next ?? now!)}
          data-preview={previewOf(now, next)}
          data-joins={next === null ? undefined : 'before after'}
        >
          {content}
        </span>
      );
    }
    const now = categoryOf(passage, marks, index);
    const next = categoryOf(passage, previewed, index);
    return (
      <Choice
        index={index}
        selected={next !== null}
        tone={toneOf(next ?? now ?? '')}
        preview={previewOf(now, next)}
        joins={joinsOf(highlights.find(span => covers(span, part)), part)}
        describedBy={(categories.length && selections.filter(span => covers(span, part)).map(tagId).join(' ')) || undefined}
        onToggle={onToggle}
      >
        {content}
      </Choice>
    );
  };

  // Linked text is there to be selected, so what opens a link is beside it.
  const markContent = (block: Block) => parts.get(block)!.map(part => (
    <Fragment key={`${part.start}-${part.index}`}>
      {renderPart(part)}
      {part.links.map(({ href, display: { start, end } }) => (
        <a key={start} href={href} className="lo-text-selection__open" aria-label={t('openLink', { text: text.slice(start, end) || href })}>↗</a>
      ))}
      {part.index !== null && tagsAfter(part)}
    </Fragment>
  ));

  const answer = showAnswer ? answerOf(passage) : [];
  const readContent = (block: Block) => {
    const links = linksIn(block.children);
    const renderText = (part: Span) => {
      const selection = selections.find(span => covers(span, part));
      const plain = text.slice(part.start, part.end);
      const content = answer.some(span => covers(span, part))
        ? <span className="lo-text-selection--answer">{plain}</span> : plain;
      return (
        <Fragment key={part.start}>
          {selection
            ? <mark className="lo-text-selection--selected" data-tone={toneOf(selection.category)} data-joins={joinsOf(selection, part)}>{content}</mark>
            : content}
          {/* A category is not part of a link's name. */}
          {!links.some(({ display }) => covers(display, part)) && tagsAfter(part)}
        </Fragment>
      );
    };
    return renderInline(block.children, { ...block.display, index: null }, {
      text: span => cutAt(span, [...selections, ...answer]).map(renderText),
      link: ({ href, display }, content) => <><a href={href}>{content}</a>{tagsAfter(display)}</>,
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
          ? <Passage key={text} passage={passage} contentOf={markContent} />
          : <Passage passage={passage} contentOf={readContent} />}
      </div>
      {marking && <div id={`${id}-end`} tabIndex={-1} />}
      {canMark && <div role="status" className="lo-text-selection__status">{t('numberSelected', { number: count(marks) })}</div>}
      {marking && categories.length > 0 && (
        <SelectionList
          items={selections.map(({ start, end, category }) => ({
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
                {category && <>{' '}<span className="lo-text-selection__tag" data-tone={toneOf(category)} dir="auto">{category}</span></>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
