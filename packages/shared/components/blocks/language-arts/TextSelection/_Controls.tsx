// packages/shared/components/blocks/language-arts/TextSelection/_Controls.tsx
//
// What surrounds a passage: radio groups, and the list of selections.

import React, { useEffect, useId, useRef } from 'react';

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
          <span className={option.tone === undefined ? undefined : 'lo-text-selection__category'} data-tone={option.tone} dir="auto">
            {option.label}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

interface SelectionListProps {
  /** `first` and `last` are choice indices: the choices of the selection. */
  items: { first: number; last: number; text: string; category: string }[];
  categories: string[];
  t: (key: string, values?: Record<string, unknown>) => string;
  /** The arguments of marks.setRange. `category` null: remove. */
  onChange: (first: number, last: number, category: string | null) => void;
}

export function SelectionList({ items, categories, t, onChange }: SelectionListProps) {
  const heading = useId();
  const group = useRef<HTMLDivElement>(null);
  // Index of the first choice of the row whose category was just changed. Its row may have merged with
  // the one before, and its control, which had the focus, gone.
  const changed = useRef<number | null>(null);
  useEffect(() => {
    if (changed.current === null) return;
    const row = items.findIndex(({ first, last }) => first <= changed.current! && changed.current! <= last);
    group.current!.querySelectorAll('select')[row]?.focus();
    changed.current = null;
  }, [items]);
  return (
    <div ref={group} role="group" aria-labelledby={heading} tabIndex={-1} className="lo-text-selection__selections">
      <div id={heading}>{t('yourSelections')}</div>
      {items.length === 0 ? <p>{t('nothingSelected')}</p> : (
        <ul>
          {items.map(({ first, last, text, category }, i) => (
            // A stored answer can have one choice in two categories.
            <li key={`${first}-${items.slice(0, i).filter(item => item.first === first).length}`}>
              <span dir="auto">{text}</span>
              <select
                value={category}
                onChange={event => { changed.current = first; onChange(first, last, event.target.value); }}
                aria-label={t('categoryOfText', { text })}
              >
                {categories.map(name => <option key={name}>{name}</option>)}
              </select>
              <button
                type="button"
                // The button goes, and focus would go with it.
                onClick={() => { group.current!.focus(); onChange(first, last, null); }}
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
