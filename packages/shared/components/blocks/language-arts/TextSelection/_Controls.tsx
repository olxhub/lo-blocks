// packages/shared/components/blocks/language-arts/TextSelection/_Controls.tsx
//
// What surrounds a passage: radio groups, and the list of selections.

import React, { useId, useRef } from 'react';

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
          <input type="radio" name={name} checked={option.value === value} onChange={() => onChange(option.value)} />
          <span className={option.tone === undefined ? undefined : 'lo-text-selection__tag'} data-tone={option.tone} dir="auto">
            {option.label}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

interface SelectionListProps {
  items: { text: string; category: string }[];
  categories: string[];
  t: (key: string, values?: Record<string, unknown>) => string;
  /** `category` null: remove. */
  onChange: (item: number, category: string | null) => void;
}

export function SelectionList({ items, categories, t, onChange }: SelectionListProps) {
  const heading = useId();
  const group = useRef<HTMLDivElement>(null);
  const remove = (item: number) => {
    // The button goes, and focus would go with it.
    group.current!.focus();
    onChange(item, null);
  };
  return (
    <div ref={group} role="group" aria-labelledby={heading} tabIndex={-1} className="lo-text-selection__list">
      <div id={heading}>{t('yourSelections')}</div>
      {items.length === 0 ? <p>{t('nothingSelected')}</p> : (
        <ul>
          {/* By position: a row stays in place, and keeps focus, when its category changes. */}
          {items.map(({ text, category }, i) => (
            <li key={i}>
              <span dir="auto">{text}</span>
              <select value={category} onChange={event => onChange(i, event.target.value)} aria-label={t('categoryOf', { text })}>
                {categories.map(name => <option key={name}>{name}</option>)}
              </select>
              <button type="button" onClick={() => remove(i)} aria-label={t('removeText', { text })}>{t('remove')}</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
