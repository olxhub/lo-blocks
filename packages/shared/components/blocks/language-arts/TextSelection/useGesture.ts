// packages/shared/components/blocks/language-arts/TextSelection/useGesture.ts
//
// Selecting with a mouse or pen: press on a choice, perhaps drag, release.
//
// One owner per change. A release on the choice of the press is a click, which
// the browser gives to the checkbox. Any other release commits here; its click
// goes to an element around both choices, so to no label. Touch, the keyboard
// and assistive technology only ever reach the checkbox.
//
// On a touch screen a pen is like a finger: it taps, and its drag scrolls.
//
// Events: gestureAnchor = address; then, on release, selections if they
// changed; then gestureAnchor = null.

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { Passage } from './types';

interface Gesture {
  passage: Passage;
  pointerId: number;
  from: number;
  to: number;
  /** What the choices become: a category, or null to clear. Fixed at the press. */
  value: string | null;
  /**
   * It ends in the next task: after the click, if one comes, and after a commit
   * is rendered, which would otherwise show the old marks in between.
   */
  released: boolean;
}

interface Options {
  passage: Passage;
  enabled: boolean;
  valueFor: (choice: number) => string | null;
  setAnchor: (choice: number | null) => void;
  commit: (from: number, to: number, value: string | null) => void;
}

function choiceAt(container: Element, element: Element | null): number | null {
  const choice = element?.closest<HTMLElement>('[data-choice]');
  return choice && container.contains(choice) ? Number(choice.dataset.choice) : null;
}

export function useGesture({ passage, enabled, valueFor, setAnchor, commit }: Options) {
  const container = useRef<HTMLDivElement>(null);

  // const [gesturePath, setGesturePath] = useFieldState(props, fields.gesturePath, []);
  // HACK/TODO: local until gesturePath is a batched field. The gestureAnchor
  // field is only a record: one left in the store has no effect.
  const [gesture, setGesture] = useState<Gesture | null>(null); // useState-ok: see HACK above
  // END HACK

  const onPointerDown = ({ target, pointerId, pointerType, isPrimary, button, ctrlKey }: ReactPointerEvent) => {
    // Control-click opens the context menu on a Mac, and may have no release.
    if (!enabled || pointerType === 'touch' || !isPrimary || button !== 0 || ctrlKey) return;
    const from = choiceAt(container.current!, target as Element);
    if (from === null) return;
    setGesture({ passage, pointerId, from, to: from, value: valueFor(from), released: false });
    setAnchor(from);
  };

  // At every render, so that the listeners see the current props.
  useEffect(() => {
    if (!gesture) return;
    const end = () => {
      setGesture(null);
      setAnchor(null);
    };
    // A gesture belongs to the passage it started on.
    if (!enabled || gesture.passage !== passage) {
      end();
      return;
    }
    if (gesture.released) {
      const timer = setTimeout(end);
      return () => clearTimeout(timer);
    }

    // Kept here too, as a release can come before the last move is rendered.
    let { to } = gesture;
    const under = ({ clientX, clientY }: PointerEvent) =>
      choiceAt(container.current!, document.elementFromPoint(clientX, clientY));
    const onMove = (event: PointerEvent) => {
      // Released where the page was not told, as under a system dialog.
      if (event.buttons === 0) {
        end();
        return;
      }
      const reached = under(event);
      // Between choices, or outside: the last one reached counts.
      if (reached === null || reached === to) return;
      to = reached;
      setGesture({ ...gesture, to });
    };
    const onUp = (event: PointerEvent) => {
      const isClick = under(event) === gesture.from;
      if (!isClick) commit(gesture.from, to, gesture.value);
      setGesture({ ...gesture, to: isClick ? gesture.from : to, released: true });
    };

    // On the window, as a drag may leave the passage.
    const listeners = new AbortController();
    const listen = (type: 'pointermove' | 'pointerup' | 'pointercancel', listener: (event: PointerEvent) => void) =>
      window.addEventListener(type, event => { if (event.pointerId === gesture.pointerId) listener(event); },
        { signal: listeners.signal });
    listen('pointermove', onMove);
    listen('pointerup', onUp);
    listen('pointercancel', end);
    return () => listeners.abort();
  });

  return {
    /** What release would do now. */
    gesture,
    containerProps: { ref: container, onPointerDown },
  };
}
