// packages/shared/components/blocks/language-arts/TextSelection/_SelectionControls.tsx
//
// The two React components of form controls that TextSelectionInput shows
// outside the DisplayText. (Terms: model.ts.) Both appear only when the
// block's OLX attribute categories= declares at least one Category.
//
//   Radios          A radio-button group above the DisplayText. The learner
//                   chooses the Category that the next selection will get.
//   SelectionList   A list below the DisplayText, headed "Your selections".
//                   Each row is one selected TokenSpan, with a menu that
//                   changes its Category and a button that clears it. With
//                   the list, a learner can review and correct what is selected
//                   without finding each word in the DisplayText again,
//                   which matters most with a keyboard.

import React, { useEffect, useId, useRef } from 'react';
import type { SelectedRange } from './selection';
import type { Category, SelectableSpanIndex } from './model';

interface RadiosProps {
  /** The group's visible name. */
  legend: string;
  /** `tone`, if given, colours the label as that Category (toneOf in _SelectableText.tsx). */
  options: { value: string; label: string; tone?: number }[];
  value: string;
  onChange: (value: string) => void;
}

export function Radios({ legend, options, value, onChange }: RadiosProps) {
  const name = useId();
  return (
    <fieldset className="lo-text-selection__radios">
      <legend>{legend}</legend>
      {options.map(option => (
        <label key={option.value}>
          <input
            type="radio"
            name={name}
            checked={option.value === value}
            onChange={() => onChange(option.value)}
          />
          <span
            className={option.tone === undefined ? undefined : 'lo-text-selection__category'}
            data-tone={option.tone}
            dir="auto"
          >
            {option.label}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

interface SelectionListProps {
  /** The selected TokenSpans, in the order of the DisplayText. */
  items: SelectedRange[];
  categories: Category[];
  t: (key: string, values?: Record<string, unknown>) => string;
  /**
   * Called to change a TokenSpan's Category, or with `category` null to remove it.
   * The arguments are those of selection.setRange().
   */
  onChange: (from: SelectableSpanIndex, to: SelectableSpanIndex, category: Category | null) => void;
}

export function SelectionList({ items, categories, t, onChange }: SelectionListProps) {
  const heading = useId();
  const group = useRef<HTMLDivElement>(null);
  // Keeping keyboard focus across a change of Category. Changing a
  // TokenSpan's Category can merge it with a neighbour, and then the menu that had
  // focus no longer exists. So the handler notes a SelectableSpan in the
  // TokenSpan here, and once the new rows are rendered, the effect below
  // focuses the row that now holds that SelectableSpan.
  //
  // useRef: holds a pending focus between an event and the next render.
  // Replay: focus is not in the log, so there is nothing to restore; nothing
  // shown or stored depends on this.
  const focusOn = useRef<number | null>(null);
  // The rows as a string, so that the effect runs when their content changes.
  // `items` itself is a new array at every render, including renders before
  // the change has arrived from the store.
  const rows = JSON.stringify(items.map(({ from, to, category }) => [from, to, category]));
  useEffect(() => {
    const selectableSpanIndex = focusOn.current;
    if (selectableSpanIndex === null) return;
    focusOn.current = null;
    const ranges = JSON.parse(rows) as [number, number, string][];
    const row = ranges.findIndex(([from, to]) => from <= selectableSpanIndex && selectableSpanIndex <= to);
    group.current!.querySelectorAll('select')[row]?.focus();
  }, [rows]);
  return (
    <div
      ref={group}
      role="group"
      aria-labelledby={heading}
      tabIndex={-1}
      className="lo-text-selection__selections"
    >
      <div id={heading}>{t('yourSelections')}</div>
      {items.length === 0 ? <p>{t('nothingSelected')}</p> : (
        <ul>
          {items.map(({ from, to, text, category }, i) => (
            // The key cannot be `from` alone: a StoredSelection can have the same
            // SelectableSpan in two Categories, as two rows.
            <li key={`${from}-${items.slice(0, i).filter(item => item.from === from).length}`}>
              <span dir="auto">{text}</span>
              <select
                value={category}
                onChange={event => {
                  focusOn.current = from;
                  onChange(from, to, event.target.value);
                }}
                aria-label={t('categoryOfText', { text })}
              >
                {categories.map(name => <option key={name}>{name}</option>)}
              </select>
              <button
                type="button"
                onClick={() => {
                  // This button is about to disappear. Move focus to the list
                  // first, or it would be lost to the top of the page.
                  group.current!.focus();
                  onChange(from, to, null);
                }}
                aria-label={t('removeText', { text })}
              >
                {t('remove')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
