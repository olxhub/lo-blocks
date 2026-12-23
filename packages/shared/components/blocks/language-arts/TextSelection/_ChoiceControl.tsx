// packages/shared/components/blocks/language-arts/TextSelection/_ChoiceControl.tsx
//
// One choice in the Mark view: a native checkbox named by its text. The
// checkbox is invisible and the text carries the whole look (textselection.css).

import React, { memo, type MouseEvent, type ReactNode } from 'react';
import type { ChoiceIndex } from './types';

interface ChoiceControlProps {
  choiceIndex: ChoiceIndex;
  selected: boolean;
  /** The index of the category: its colour. */
  tone: number;
  /** During a drag, what release would do to this choice, if anything. */
  preview?: 'select' | 'clear';
  /** Id of the element that names the category. */
  describedBy?: string;
  onToggle: (choiceIndex: ChoiceIndex) => void;
  children: ReactNode;
}

/**
 * Gives a click on the text to the checkbox. Not left to the label: Firefox
 * drops the click if the mouse moved about 2px since the press.
 */
function forwardClick(event: MouseEvent<HTMLLabelElement>) {
  const checkbox = event.currentTarget.querySelector('input')!;
  if (event.target === checkbox) return;
  event.preventDefault();
  // As after any mouse click, no focus ring.
  checkbox.focus({ preventScroll: true, focusVisible: false } as FocusOptions);
  checkbox.click();
}

// Every checkbox is a tab stop: slow in a long passage, hence the skip link,
// but it is what screen readers support.
// TODO(later): one tab stop for a window of words, with arrow keys inside it,
// once tested with screen readers.
//
// memo, to avoid re-rendering every choice: a passage can have hundreds, and a
// drag renders the block at every word. With it only the choices whose look
// changes render (tested with 700). Replay: a pure function of its props.
export const ChoiceControl = memo(function ChoiceControl({
  choiceIndex, selected, tone, preview, describedBy, onToggle, children,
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
      >
        {children}
      </span>
    </label>
  );
});
