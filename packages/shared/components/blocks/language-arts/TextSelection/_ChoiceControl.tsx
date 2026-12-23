// packages/shared/components/blocks/language-arts/TextSelection/_ChoiceControl.tsx
//
// One choice in the Mark view.
//
// To the browser, the keyboard and a screen reader it is a native checkbox,
// whose label is the choice's text: "forget, checkbox, not checked". To the
// eye there is no box. The checkbox is invisible, and the text itself shows
// whether it can be selected, is selected, or has focus (textselection.css).
//
//   <label data-choice="1">
//     <input type="checkbox">      invisible
//     <span>forget</span>          styled by state
//   </label>

import React, { memo, type MouseEvent, type ReactNode } from 'react';
import type { ChoiceIndex } from './types';

interface ChoiceControlProps {
  choiceIndex: ChoiceIndex;
  selected: boolean;
  /** Which highlight colour: the index of its category (toneOf in _annotations.tsx). */
  tone: number;
  /** Set during a drag that would change this choice: what releasing would do. */
  preview?: 'select' | 'clear';
  /** DOM id of the label that names this choice's category, if it has one. */
  describedBy?: string;
  /** Called when the checkbox changes, however that was caused. */
  onToggle: (choiceIndex: ChoiceIndex) => void;
  /** The choice's text, already rendered. */
  children: ReactNode;
}

/**
 * Passes a click on the text to the checkbox. A <label> normally does this
 * by itself, but Firefox does not if the mouse moved a couple of pixels
 * between press and release, which it often does.
 */
function forwardClick(event: MouseEvent<HTMLLabelElement>) {
  const checkbox = event.currentTarget.querySelector('input')!;
  if (event.target === checkbox) return;
  event.preventDefault();
  // Focus the checkbox as a real click would, without the keyboard's focus ring.
  checkbox.focus({ preventScroll: true, focusVisible: false } as FocusOptions);
  checkbox.click();
}

// Keyboard: every checkbox is a tab stop. That is slow in a long passage,
// which is why the block has a "skip the passage" link, but it is the
// behaviour screen readers expect of checkboxes.
// TODO(later): one tab stop for a group of words, with arrow keys inside it,
// once that has been tested with screen readers.
//
// memo: avoids re-rendering every choice. A passage can have hundreds, and a
// drag re-renders the block at every word it crosses. With memo, only the
// choices whose look changes re-render (a test checks this with 700).
// Replay: the component is a pure function of its props.
export const ChoiceControl = memo(function ChoiceControl({
  choiceIndex, selected, tone, preview, describedBy, onToggle, children,
}: ChoiceControlProps) {
  return (
    // data-choice is how useGesture.ts finds which choice is under the pointer.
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
