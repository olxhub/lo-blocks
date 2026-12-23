// packages/shared/components/blocks/language-arts/TextSelection/_TextSelectionInput.tsx
//
// Click, tap or keyboard selection of choices.
//
// INTERIM: to be rebuilt to section 5 of the design (native checkboxes,
// dragging, categories, Read / Mark). Until then `gestureAnchor` and `mode`
// are not used, and selections go to the active category, which cannot be
// changed here.
//
// ARIA: a labelled group of toggle buttons inside ordinary headings,
// paragraphs and lists. Not a listbox: that would hide the document structure
// from screen readers. The buttons are <span>s because <button> cannot wrap
// across lines. The group is one tab stop; see navigation.ts for the arrows.

'use client';

import React, { useId, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import RenderMarkdown from '@/components/common/RenderMarkdown';
import { useBlockTranslation } from '@/lib/i18n/blockI18n';
import { useInputReadOnly } from '@/lib/player/inputInteraction';
import { useGraderAnswer } from '@/lib/player/useGraderAnswer';
import { useFieldState, useValue } from '@/lib/state';
import type { RuntimeProps } from '@/lib/types';
import { DisplayError } from '@/lib/util/debug';
import { activityOf } from './authoring';
import { count, decode, encode, isSelected, ranges, setRange, texts, type Marks } from './marks';
import { destination } from './navigation';
import { Passage, type Part } from './_Passage';
import type { Selection } from './types';

const NOTHING: Selection[] = [];

const covers = (spans: { offset: number; length: number }[], { start, end }: Part) =>
  spans.some(({ offset, length }) => offset <= start && end <= offset + length);

export default function TextSelectionInput(props: RuntimeProps) {
  const { fields, target } = props;
  const { value: targetText, error } = useValue(props, { target: target ?? null, fallback: '' });
  const { prompt, passage } = activityOf(props, targetText);
  const { t } = useBlockTranslation(props);
  const [selections, setSelections] = useFieldState(props, fields.selections, NOTHING);
  const [activeCategory] = useFieldState(props, fields.activeCategory, null);
  const locked = useInputReadOnly(props) || props.readonly;
  // The platform takes an input's target= to be its grader. Here it is the passage.
  const { showAnswer } = useGraderAnswer({ ...props, target: undefined });
  const container = useRef<HTMLDivElement>(null);
  const id = useId();
  // useState-ok: which unit Tab returns to is not learner data
  const [tabStop, setTabStop] = useState(0);

  const marks = decode(passage, selections);
  const active = passage.categories.includes(activeCategory) ? activeCategory : passage.categories[0] ?? '';
  const selected = ranges(passage, marks);
  const key = passage.choices.reduce<Marks>((all, { role }, choice) =>
    (role === 'required' ? setRange(passage, all, choice, choice, active) : all), new Set());
  const answer = showAnswer ? ranges(passage, key) : [];

  const toggle = (choice: number) => {
    const next = encode(passage, setRange(passage, marks, choice, choice, isSelected(marks, choice) ? null : active));
    // The platform logs every write, changed or not.
    if (JSON.stringify(next) !== JSON.stringify(selections)) setSelections(next);
  };

  const unitOf = (element: HTMLElement) => Number(element.dataset.unit);
  const unitElementAt = (target: EventTarget) => (target as Element).closest<HTMLElement>('[data-unit]');

  const onClick = ({ target }: MouseEvent) => {
    const element = unitElementAt(target);
    // Dragging over text to copy it also ends in a click.
    const native = window.getSelection();
    const copying = native && !native.isCollapsed && container.current!.contains(native.anchorNode);
    if (element && !copying) toggle(unitOf(element));
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const element = unitElementAt(event.target);
    if (!element || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      if (!event.repeat) toggle(unitOf(element));
      return;
    }
    const elements = Array.from(container.current!.querySelectorAll<HTMLElement>('[data-unit]'));
    const from = elements.indexOf(element);
    const to = destination(elements, from, event.key);
    if (to === null) return;
    event.preventDefault();
    elements[to].focus();
  };

  const renderPart = (part: Part, content: ReactNode) => {
    const highlighted = covers(selected, part);
    const className = [
      part.choice !== null && !locked && 'lo-text-selection__unit',
      highlighted && 'lo-text-selection--selected',
      covers(answer, part) && 'lo-text-selection--answer',
    ].filter(Boolean).join(' ') || undefined;

    if (part.choice === null) return className ? <span className={className}>{content}</span> : content;
    if (locked) return highlighted ? <mark className={className}>{content}</mark> : <span className={className}>{content}</span>;
    return (
      <span
        className={className}
        role="button"
        aria-pressed={highlighted}
        tabIndex={part.choice === Math.min(tabStop, passage.choices.length - 1) ? 0 : -1}
        data-unit={part.choice}
        onFocus={() => setTabStop(part.choice!)}
      >
        {content}
      </span>
    );
  };

  if (error) return <DisplayError props={props} title="TextSelectionInput" message={error} />;

  return (
    <div className="lo-text-selection">
      <div id={`${id}-prompt`} dir="auto">
        <RenderMarkdown ns={props.runtime.ns}>{prompt}</RenderMarkdown>
      </div>
      <div
        ref={container}
        role="group"
        aria-labelledby={prompt ? `${id}-prompt` : undefined}
        aria-describedby={locked ? undefined : `${id}-hint`}
        className="lo-text-selection__passage rendered-markdown"
        onClick={locked ? undefined : onClick}
        onKeyDown={locked ? undefined : onKeyDown}
      >
        <Passage passage={passage} renderPart={renderPart} />
      </div>
      {!locked && (
        <div className="lo-text-selection__footer">
          <span role="status">{t('numberSelected', { number: count(marks) })}</span>
          <span id={`${id}-hint`} className="lo-text-selection__hint">
            {t('selectByKeyboard')}
          </span>
        </div>
      )}
      {showAnswer && answer.length > 0 && (
        <div className="lo-text-selection__answer">
          {t('correctAnswer')}
          <ul>
            {texts(passage, key).map((text, i) => <li key={i} dir="auto">{text}</li>)}
          </ul>
        </div>
      )}
    </div>
  );
}
