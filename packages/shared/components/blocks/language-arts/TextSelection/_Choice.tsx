// packages/shared/components/blocks/language-arts/TextSelection/_Choice.tsx
//
// A choice: a native checkbox named by its text. The checkbox is invisible and
// the text carries the whole look (textselection.css).

import React, { memo, type ReactNode } from 'react';

interface ChoiceProps {
  index: number;
  selected: boolean;
  /** Which colour. */
  tone: number;
  /** During a drag, what release would do to this choice, if anything. */
  preview?: 'select' | 'clear';
  /** "before", "after" or both: where its highlight goes on into the text beside it. */
  joins?: string;
  /** Id of the element that names the category. */
  describedBy?: string;
  onToggle: (index: number) => void;
  children: ReactNode;
}

// Every checkbox is a tab stop, also in a passage of hundreds of words. That
// is slow for keyboard users, who have the skip link, but it is the native
// behaviour that screen readers support. The alternative, one tab stop for a
// window of words with arrow keys inside it, needs testing with screen readers
// first.
//
// Memoized, as a passage can have hundreds and a drag renders at every word.
export const Choice = memo(function Choice({
  index, selected, tone, preview, joins, describedBy, onToggle, children,
}: ChoiceProps) {
  return (
    <label className="lo-text-selection__choice" data-choice={index}>
      <input
        type="checkbox"
        checked={selected}
        onChange={() => onToggle(index)}
        aria-describedby={describedBy}
      />
      <span
        className={selected ? 'lo-text-selection--selected' : undefined}
        data-tone={tone}
        data-preview={preview}
        data-joins={joins}
      >
        {children}
      </span>
    </label>
  );
});
