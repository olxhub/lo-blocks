// packages/shared/components/blocks/language-arts/TextSelection/_Controls.tsx
//
// What surrounds a passage: radio groups, and the list of selections.

import React, { useEffect, useId, useRef } from 'react';
import type { SelectedRange } from './marks';
import type { ChoiceIndex } from './types';

interface RadiosProps {
  legend: string;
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
  items: SelectedRange[];
  categories: string[];
  t: (key: string, values?: Record<string, unknown>) => string;
  /** The arguments of marks.setRange. `category` null: remove. */
  onChange: (from: ChoiceIndex, to: ChoiceIndex, category: string | null) => void;
}

export function SelectionList({ items, categories, t, onChange }: SelectionListProps) {
  const heading = useId();
  const group = useRef<HTMLDivElement>(null);
  // useRef: the choice whose row should have the focus once a change of
  // category is rendered: rows may merge then, and the control that had the
  // focus goes. Replay: focus is not in the log, so there is none to restore;
  // nothing shown or stored depends on this.
  const focusOn = useRef<number | null>(null);
  // By value, as `items` is a new array at every render, also before the change
  // arrives.
  const rows = JSON.stringify(items.map(({ from, to, category }) => [from, to, category]));
  useEffect(() => {
    const choiceIndex = focusOn.current;
    if (choiceIndex === null) return;
    focusOn.current = null;
    const ranges = JSON.parse(rows) as [number, number, string][];
    const row = ranges.findIndex(([from, to]) => from <= choiceIndex && choiceIndex <= to);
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
            // A stored answer can have one choice in two categories.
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
                  // The button goes, and focus would go with it.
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
