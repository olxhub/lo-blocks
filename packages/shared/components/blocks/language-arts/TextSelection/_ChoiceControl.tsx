// packages/shared/components/blocks/language-arts/TextSelection/_ChoiceControl.tsx
//
// One choice in the Mark view: a native checkbox named by its text. The
// checkbox is invisible and the text carries the whole look (textselection.css).

import React, { memo, type MouseEvent, type ReactNode } from 'react';

interface ChoiceControlProps {
  choiceIndex: number;
  selected: boolean;
  /** Which of the colours: the index of the category among those declared. */
  tone: number;
  /** During a drag, what release would do to this choice, if anything. */
  preview?: 'select' | 'clear';
  /** "before", "after" or both: where its highlight goes on into the text beside it. */
  joins?: string;
  /** Id of the element that names the category. */
  describedBy?: string;
  onToggle: (choiceIndex: number) => void;
  children: ReactNode;
}

/**
 * Gives a click on the text to the checkbox. Not left to the label: Firefox
 * drops the click if the mouse moved more than about 2px since the press, as
 * in a drag along one sentence.
 */
function forwardClick(event: MouseEvent<HTMLLabelElement>) {
  const checkbox = event.currentTarget.querySelector('input')!;
  if (event.target === checkbox) return;
  event.preventDefault();
  // As after any mouse click, no focus ring.
  checkbox.focus({ preventScroll: true, focusVisible: false } as FocusOptions);
  checkbox.click();
}

// Every checkbox is a tab stop, also in a passage of hundreds of words. That
// is slow for keyboard users, who have the skip link, but it is the native
// behaviour that screen readers support.
// TODO(later): one tab stop for a window of words, with arrow keys inside it.
// It needs testing with screen readers first.
//
// Memoized, as a passage can have hundreds and a drag renders at every word.
export const ChoiceControl = memo(function ChoiceControl({
  choiceIndex, selected, tone, preview, joins, describedBy, onToggle, children,
}: ChoiceControlProps) {
  return (
    // useGesture.ts finds the choice under the pointer by data-choice.
    <label className="lo-text-selection__choice" data-choice={choiceIndex} onClick={forwardClick}>
      <input
        type="checkbox"
        checked={selected}
        onChange={() => onToggle(choiceIndex)}
        aria-describedby={describedBy}
      />
      <span
        className={selected ? 'lo-text-selection__selected' : undefined}
        data-tone={tone}
        data-preview={preview}
        data-joins={joins}
      >
        {children}
      </span>
    </label>
  );
});
