// packages/shared/components/blocks/language-arts/TextSelection/_SelectableControl.tsx
//
// The React component for one selectable span while the learner can change
// the answer. (Terms: model.ts.) The component is an HTML checkbox whose
// <label> is the selectable span's text. A screen reader announces, for
// example, "forget, checkbox, not checked". The <input> is visually hidden,
// and textselection.css styles the label's text to show whether the
// selectable span is selected or has keyboard focus.
//
// A native checkbox gives keyboard operation and screen-reader announcements
// without extra code. The component is wrapped in React.memo because one
// display text can hold several hundred selectable spans.
//
//   <label data-selectable="1">
//     <input type="checkbox">      invisible
//     <span>forget</span>          styled by state
//   </label>

import React, { memo, type MouseEvent, type ReactNode } from 'react';
import type { SelectableSpanIndex } from './model';

interface SelectableControlProps {
  selectableSpanIndex: SelectableSpanIndex;
  selected: boolean;
  /** Which highlight colour: the index of its category (toneOf in _SelectableText.tsx). */
  tone: number;
  /** Set during a drag that would change this selectable span: what releasing would do. */
  preview?: 'select' | 'clear';
  /** DOM id of the label that names this selectable span's category, if it has one. */
  describedBy?: string;
  /** Called when the checkbox changes, however that was caused. */
  onToggle: (selectableSpanIndex: SelectableSpanIndex) => void;
  /** The selectable span's text, already rendered. */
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
// memo: avoids re-rendering every selectable span. A passage can have
// hundreds, and a drag re-renders the block at every word it crosses. With
// memo, only the selectable spans whose look changes re-render (a test checks
// this with 700).
// Replay: the component is a pure function of its props.
export const SelectableControl = memo(function SelectableControl({
  selectableSpanIndex, selected, tone, preview, describedBy, onToggle, children,
}: SelectableControlProps) {
  return (
    // data-selectable is how useDragSelection.ts finds which selectable span is under the pointer.
    <label
      className="lo-text-selection__selectable"
      data-selectable={selectableSpanIndex}
      onClick={forwardClick}
    >
      <input
        type="checkbox"
        checked={selected}
        onChange={() => onToggle(selectableSpanIndex)}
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
