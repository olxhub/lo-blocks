// packages/shared/components/blocks/language-arts/TextSelection/_Choice.tsx
//
// A choice: a native checkbox named by its text. A label can hold only inline
// content, which is all that a choice has.

import React, { memo, type ReactNode } from 'react';

interface ChoiceProps {
  index: number;
  /**
   * True: a small visible checkbox at the start. One rectangle stretched over
   * several lines would cover its neighbours.
   * False: an invisible one stretched over the text. Not clipped to a pixel, so
   * that it is found by touch exploration.
   */
  wraps: boolean;
  selected: boolean;
  /** Which colour. */
  tone: number;
  /** Id of the element that names the category. */
  describedBy?: string;
  onToggle: (index: number) => void;
  children: ReactNode;
}

// Every checkbox is a tab stop, also in a passage of hundreds of words. That
// is slow for keyboard users, who have the skip link, but it is the native
// behaviour that screen readers support. The alternative, one tab stop for a
// window of words with arrow keys inside it, needs testing with screen readers
// first (use case 21 of the design).
//
// Memoized, as a passage can have hundreds and a drag renders at every word.
export const Choice = memo(function Choice({
  index, wraps, selected, tone, describedBy, onToggle, children,
}: ChoiceProps) {
  return (
    <label className={`lo-text-selection__choice lo-text-selection__choice--${wraps ? 'wrapping' : 'word'}`} data-choice={index}>
      <input
        type="checkbox"
        checked={selected}
        onChange={() => onToggle(index)}
        aria-describedby={describedBy}
      />
      <span className={selected ? 'lo-text-selection--selected' : undefined} data-tone={tone}>{children}</span>
    </label>
  );
});
