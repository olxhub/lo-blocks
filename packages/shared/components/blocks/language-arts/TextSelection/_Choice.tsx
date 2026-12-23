// packages/shared/components/blocks/language-arts/TextSelection/_Choice.tsx
//
// A choice: a native checkbox named by its text. A label can hold only inline
// content, which is all that a choice has.

import React, { memo, type ReactNode } from 'react';

/**
 * - `word`: an invisible checkbox stretched over the text, which cannot wrap.
 *   Not clipped to a pixel, so that it is found by touch exploration.
 * - `wrapping`: a small visible checkbox at the start. One rectangle stretched
 *   over several lines would cover its neighbours.
 * - `linked`: the checkbox is beside the text and there is no label, so that
 *   the link stays a link.
 */
export type ChoiceLayout = 'word' | 'wrapping' | 'linked';

interface ChoiceProps {
  index: number;
  id: string;
  layout: ChoiceLayout;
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
  index, id, layout, selected, tone, describedBy, onToggle, children,
}: ChoiceProps) {
  const Wrapper = layout === 'linked' ? 'span' : 'label';
  return (
    <Wrapper className={`lo-text-selection__choice lo-text-selection__choice--${layout}`} data-choice={index}>
      <input
        type="checkbox"
        checked={selected}
        onChange={() => onToggle(index)}
        aria-labelledby={layout === 'linked' ? id : undefined}
        aria-describedby={describedBy}
      />
      <span id={id} className={selected ? 'lo-text-selection--selected' : undefined} data-tone={tone}>{children}</span>
    </Wrapper>
  );
});
