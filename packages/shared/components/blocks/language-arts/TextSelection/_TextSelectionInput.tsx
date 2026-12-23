// packages/shared/components/blocks/language-arts/TextSelection/_TextSelectionInput.tsx
//
// Click, tap or keyboard selection of units. No dragging yet.
//
// ARIA: a labelled group of toggle buttons inside ordinary headings,
// paragraphs and lists. Not a listbox: that would hide the document structure
// from screen readers. The buttons are <span>s because <button> cannot wrap
// across lines. The group is one tab stop; see navigation.ts for the arrows.

'use client';

import React, { useId, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import RenderMarkdown from '@/components/common/RenderMarkdown';
import type { HighlightSpan } from '@/lib/highlight';
import { useBlockTranslation } from '@/lib/i18n/blockI18n';
import { useInputReadOnly } from '@/lib/player/inputInteraction';
import { useGraderAnswer } from '@/lib/player/useGraderAnswer';
import { useFieldState } from '@/lib/state';
import type { RuntimeProps } from '@/lib/types';
import type { PassageKids } from './authoring';
import { destination } from './navigation';
import { Passage, type Piece } from './_Passage';
import { canonicalizeSelection, selectionToSpans, unitTokens } from './selection';

const NOTHING: number[] = [];

const covers = (spans: HighlightSpan[], { start, end }: Piece) =>
  spans.some(({ offset, length }) => offset <= start && end <= offset + length);

export default function TextSelectionInput(props: RuntimeProps) {
  const { fields } = props;
  const { parsed: model } = props.kids as unknown as PassageKids;
  const { t } = useBlockTranslation(props);
  const [selection, setSelection] = useFieldState(props, fields.selections, NOTHING);
  const locked = useInputReadOnly(props) || props.readonly;
  const { showAnswer } = useGraderAnswer(props);
  const passage = useRef<HTMLDivElement>(null);
  const id = useId();
  // useState-ok: which unit Tab returns to is not learner data
  const [tabStop, setTabStop] = useState(0);

  const required = model.segments.filter(segment => segment.role === 'required');
  const selected = selectionToSpans(model, selection);
  const answer = showAnswer ? selectionToSpans(model, required.flatMap(segment => segment.tokens)) : [];

  const write = (tokens: number[]) => {
    const next = canonicalizeSelection(model, tokens);
    // The platform logs every write, changed or not.
    if (next.length !== selection.length || next.some((token, i) => token !== selection[i])) setSelection(next);
  };
  const toggle = (unit: number) => {
    const tokens = unitTokens(model, unit);
    write(tokens.every(token => selection.includes(token))
      ? selection.filter(token => !tokens.includes(token))
      : [...selection, ...tokens]);
  };

  const unitOf = (element: HTMLElement) => Number(element.dataset.unit);
  const unitElementAt = (target: EventTarget) => (target as Element).closest<HTMLElement>('[data-unit]');

  const onClick = ({ target }: MouseEvent) => {
    const element = unitElementAt(target);
    // Dragging over text to copy it also ends in a click.
    const native = window.getSelection();
    const copying = native && !native.isCollapsed && passage.current!.contains(native.anchorNode);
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
    const elements = Array.from(passage.current!.querySelectorAll<HTMLElement>('[data-unit]'));
    const from = elements.indexOf(element);
    const to = destination(elements, from, event.key);
    if (to === null) return;
    event.preventDefault();
    if (event.shiftKey && model.unit === 'word') {
      // Selects from here to there inclusive. Never deselects: Space does that.
      const passed = elements.slice(Math.min(from, to), Math.max(from, to) + 1);
      write([...selection, ...passed.flatMap(e => unitTokens(model, unitOf(e)))]);
    }
    elements[to].focus();
  };

  const renderPiece = (piece: Piece, content: ReactNode) => {
    const isSelected = covers(selected, piece);
    const className = [
      piece.unit !== null && !locked && 'lo-text-selection__unit',
      isSelected && 'lo-text-selection--selected',
      covers(answer, piece) && 'lo-text-selection--answer',
    ].filter(Boolean).join(' ') || undefined;

    if (piece.unit === null) return className ? <span className={className}>{content}</span> : content;
    if (locked) return isSelected ? <mark className={className}>{content}</mark> : <span className={className}>{content}</span>;
    return (
      <span
        className={className}
        role="button"
        aria-pressed={isSelected}
        tabIndex={piece.unit === Math.min(tabStop, model.units.length - 1) ? 0 : -1}
        data-unit={piece.unit}
        onFocus={() => setTabStop(piece.unit!)}
      >
        {content}
      </span>
    );
  };

  const count = model.units.filter(({ display }) => covers(selected, { ...display, unit: null })).length;

  return (
    <div className="lo-text-selection">
      <div id={`${id}-prompt`} dir="auto">
        <RenderMarkdown ns={props.runtime.ns}>{model.prompt}</RenderMarkdown>
      </div>
      <div
        ref={passage}
        role="group"
        aria-labelledby={`${id}-prompt`}
        aria-describedby={locked ? undefined : `${id}-hint`}
        className="lo-text-selection__passage rendered-markdown"
        onClick={locked ? undefined : onClick}
        onKeyDown={locked ? undefined : onKeyDown}
      >
        <Passage model={model} renderPiece={renderPiece} />
      </div>
      {!locked && (
        <div className="lo-text-selection__footer">
          <span role="status">{t('numberSelected', { number: count })}</span>
          <span id={`${id}-hint`} className="lo-text-selection__hint">
            {t(model.unit === 'word' ? 'selectWordsByKeyboard' : 'selectByKeyboard')}
          </span>
        </div>
      )}
      {showAnswer && required.length > 0 && (
        <div className="lo-text-selection__answer">
          {t('correctAnswer')}
          <ul>
            {required.map(({ display }, i) => <li key={i} dir="auto">{model.text.slice(display.start, display.end)}</li>)}
          </ul>
        </div>
      )}
    </div>
  );
}
