// packages/shared/components/blocks/language-arts/TextSelection/_TextSelectionInput.tsx
//
// A passage to select from, in two views. Mark: each choice is a native
// checkbox inside ordinary headings, paragraphs and lists. Read: plain prose
// with the selections shown; also used when read-only and with the answer.
//
// The change event of a checkbox is the path for a click, a tap, the keyboard and
// assistive technology; useGesture.ts is the path for a drag. Both end in `edit`.
//
// TODO(later): test with screen readers. None has been tried.

'use client';

import React, {
  Fragment, useCallback, useId, useLayoutEffect, useMemo, useRef,
  type MouseEvent, type ReactNode,
} from 'react';
import RenderMarkdown from '@/components/common/RenderMarkdown';
import { useBlockTranslation } from '@/lib/i18n/blockI18n';
import { useInputReadOnly } from '@/lib/player/inputInteraction';
import { useGraderAnswer } from '@/lib/player/useGraderAnswer';
import { updateField, useFieldState, useValue } from '@/lib/state';
import type { RuntimeProps } from '@/lib/types';
import { DisplayError } from '@/lib/util/debug';
import { addressOf } from './address';
import { activityOf } from './authoring';
import { answerRanges } from './grading';
import {
  categoryOf, countSelected, decode, encode, isSelected, selectedRanges, setRange,
  type Marks, type SelectedRange,
} from './marks';
import { ChoiceControl } from './_ChoiceControl';
import { Radios, SelectionList } from './_Controls';
import { linksIn, overlaps, PassageView, renderInline, type Link, type Part } from './_PassageView';
import { NO_CATEGORY, type Block, type Passage, type Selection, type TextRange } from './types';
import { useGesture } from './useGesture';

const NO_SELECTIONS: Selection[] = [];
/** i18n keys of the words that name a role beside its text. */
const ROLE_LABEL = { optional: 'answerOptional', decoy: 'answerDecoy' } as const;
const covers = (outer: TextRange, inner: TextRange) =>
  outer.start <= inner.start && inner.end <= outer.end;

/** A range cut at every edge of the others, so that each part is styled once. */
function cutAt({ start, end }: TextRange, others: TextRange[]): TextRange[] {
  const inside = others
    .flatMap(other => [other.start, other.end])
    .filter(edge => start < edge && edge < end);
  const edges = [...new Set([start, ...inside, end])].sort((a, b) => a - b);
  return edges.slice(1).map((edge, i) => ({ start: edges[i], end: edge }));
}

interface MarkPart extends Part {
  content: ReactNode;
  /** Those that end here. */
  links: Link[];
}

/** How a range is annotated; see `annotated` in the component. */
interface AnnotationOptions {
  /** The choice that the range is, if it is one. */
  choiceIndex?: number | null;
  /** Links to open, shown after the range. */
  links?: Link[];
  /** Whether the labels of the categories and roles that end in the range follow it. */
  labels?: boolean;
}

/**
 * For the Mark view: the choices in a block, and the gaps around them, which
 * may hold only an image. Built once per passage, so that a memoized choice
 * gets the same content at each render.
 */
function partsOf({ text, choices }: Passage, { display, children }: Block): MarkPart[] {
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

export default function TextSelectionInput(props: RuntimeProps) {
  const { fields, target } = props;
  const { value: targetText, error } = useValue(props, { target: target ?? null, fallback: '' });
  const { prompt, passage } = activityOf(props, targetText);
  const { text, categories } = passage;
  const { t } = useBlockTranslation(props);
  const id = useId();

  const [selections, setSelections] = useFieldState(props, fields.selections, NO_SELECTIONS);
  const marks = decode(passage, selections);
  // The one way to change the answer, with the arguments of marks.setRange. It
  // starts from the marks as rendered: the store and React handle a write in
  // microtasks, so before the browser's next event.
  const edit = (from: number, to: number, category: string | null) => {
    const next = encode(passage, setRange(passage, marks, from, to, category));
    // The platform logs every write, changed or not. encode() is canonical, so
    // equal answers are equal as JSON.
    if (JSON.stringify(next) !== JSON.stringify(selections)) setSelections(next);
  };
  const [storedCategory, setActiveCategory] = useFieldState(props, fields.activeCategory, null);
  const activeCategory = categories.includes(storedCategory)
    ? storedCategory
    : categories[0] ?? NO_CATEGORY;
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
  const categoryOnPress = (choiceIndex: number) =>
    (isSelected(marks, choiceIndex) ? null : activeCategory);
  const { gesture: preview, containerProps } = useGesture({
    passage,
    enabled: inMarkView,
    categoryOnPress,
    setAnchor: choiceIndex => {
      const address = choiceIndex === null ? null : addressOf(passage, passage.choices[choiceIndex]);
      updateField(props, fields.gestureAnchor, address);
    },
    commit: edit,
  });

  // The same function at every render, or every choice would render again.
  const toggle = useRef<(choiceIndex: number) => void>(null!);
  // Not during render, which React may abandon.
  useLayoutEffect(() => {
    toggle.current = choiceIndex => edit(choiceIndex, choiceIndex, categoryOnPress(choiceIndex));
  });
  const onToggle = useCallback((choiceIndex: number) => toggle.current(choiceIndex), []);

  const parts = useMemo(
    () => new Map(passage.blocks.map(block => [block, partsOf(passage, block)])),
    [passage],
  );

  if (error) return <DisplayError props={props} title="TextSelectionInput" message={error} />;

  const shown = selectedRanges(passage, marks);
  const previewMarks = preview
    ? setRange(passage, marks, preview.from, preview.to, preview.category)
    : marks;
  const previewed = preview ? selectedRanges(passage, previewMarks) : shown;
  const answer = showAnswer ? answerRanges(passage) : [];
  const correct = answer.filter(({ role }) => role === 'required');
  // The index of the category, and 0 when none are declared. textselection.css
  // has four colours.
  const toneOf = (category: string) => Math.max(0, categories.indexOf(category));

  // Categories in words. Outside the label, as they are not the choice's name.
  // From what is selected, not the preview: a label moves the text after it,
  // which must not happen under a dragging pointer.
  const categoryLabelId = ({ start, category }: SelectedRange) =>
    `${id}-category-${start}-${toneOf(category)}`;
  const endsIn = (range: TextRange) => ({ end }: TextRange) => range.start < end && end <= range.end;
  // With the answer, optional and decoy text is named too: the correct answer
  // is listed below the passage.
  const labelsAfter = (range: TextRange): ReactNode => (
    <>
      {categories.length > 0 && shown.filter(endsIn(range)).map(selected => (
        <span
          key={categoryLabelId(selected)}
          id={categoryLabelId(selected)}
          className="lo-text-selection__category"
          data-tone={toneOf(selected.category)}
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

  /**
   * The one place a highlight is drawn, in either view. `range` is a choice
   * (then a checkbox), or text that no selection or answer covers only partly.
   */
  const annotated = (
    range: TextRange,
    content: ReactNode,
    { choiceIndex = null, links = [], labels = true }: AnnotationOptions = {},
  ) => {
    // Null is unselected. `next` is what a release of the drag would make it.
    const categoryIn = (ranges: SelectedRange[], of: Marks) => (choiceIndex === null
      ? ranges.find(selected => covers(selected, range))?.category ?? null
      : categoryOf(passage, of, choiceIndex));
    const now = categoryIn(shown, marks);
    const next = categoryIn(previewed, previewMarks);
    const tone = toneOf(next ?? now ?? NO_CATEGORY);
    const change = now === next ? undefined : next === null ? 'clear' : 'select';

    const role = answer.find(marked => covers(marked, range))?.role;
    const inner = role
      ? <span className="lo-text-selection__answer-text" data-role={role}>{content}</span>
      : content;

    let highlighted = inner;
    if (choiceIndex !== null) {
      const labelIds = categories.length
        ? shown.filter(selected => covers(selected, range)).map(categoryLabelId).join(' ')
        : '';
      highlighted = (
        <ChoiceControl
          choiceIndex={choiceIndex}
          selected={next !== null}
          tone={tone}
          preview={change}
          describedBy={labelIds || undefined}
          onToggle={onToggle}
        >
          {inner}
        </ChoiceControl>
      );
    } else if (now !== null || next !== null) {
      const Highlight = inMarkView ? 'span' : 'mark';
      highlighted = (
        <Highlight
          className={next === null ? undefined : 'lo-text-selection__selected'}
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
            aria-label={t('openLink', { text: text.slice(start, end) || href })}
          >
            ↗
          </a>
        ))}
        {labels && labelsAfter(range)}
      </Fragment>
    );
  };

  // Mark: a checkbox around each choice, which holds its markup. Read: the
  // markup, links included, around the highlights.
  const renderBlock = (block: Block) => {
    if (inMarkView) {
      return parts.get(block)!.map(({ content, ...part }) => annotated(part, content, part));
    }
    const links = linksIn(block.children);
    const inLink = (range: TextRange) => links.some(({ display }) => covers(display, range));
    return renderInline(block.children, { ...block.display, choiceIndex: null }, {
      // A category is not part of a link's name: its label follows the link.
      text: range => cutAt(range, [...shown, ...answer]).map(piece =>
        annotated(piece, text.slice(piece.start, piece.end), { labels: !inLink(piece) })),
      link: ({ href, display }, content) => (
        <>
          <a href={href}>{content}</a>
          {labelsAfter(display)}
        </>
      ),
    });
  };

  // Not left to the link: the URL's fragment belongs to the application.
  const skip = (event: MouseEvent) => {
    event.preventDefault();
    document.getElementById(`${id}-end`)!.focus();
  };

  const markViewClass = inMarkView ? ' lo-text-selection__passage--mark-view' : '';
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
      {inMarkView && (
        <a href={`#${id}-end`} onClick={skip} className="lo-text-selection__skip">
          {t('skipPassage')}
        </a>
      )}
      <div
        {...containerProps}
        role="group"
        aria-labelledby={prompt ? `${id}-prompt` : undefined}
        aria-label={prompt ? undefined : t('passage')}
        className={`lo-text-selection__passage rendered-markdown${markViewClass}`}
      >
        {/* By text: a word that is replaced under the pointer must take the click with it. */}
        <PassageView key={inMarkView ? text : 'read'} passage={passage} contentOf={renderBlock} />
      </div>
      {inMarkView && <div id={`${id}-end`} tabIndex={-1} />}
      {canEdit && (
        <div role="status" className="lo-text-selection__status">
          {t('numberSelected', { number: countSelected(marks) })}
        </div>
      )}
      {inMarkView && categories.length > 0 && (
        <SelectionList
          items={shown}
          categories={categories}
          t={t}
          onChange={edit}
        />
      )}
      {correct.length > 0 && (
        <div className="lo-text-selection__answer">
          {t('correctAnswer')}
          <ul>
            {correct.map(({ start, text: words, category }) => (
              <li key={start} dir="auto">
                {words}
                {category && (
                  <>
                    {' '}
                    <span className="lo-text-selection__category" data-tone={toneOf(category)} dir="auto">
                      {category}
                    </span>
                  </>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
