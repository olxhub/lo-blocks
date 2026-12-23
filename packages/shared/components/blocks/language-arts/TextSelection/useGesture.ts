// packages/shared/components/blocks/language-arts/TextSelection/useGesture.ts
//
// Selecting with a mouse or pen: press on a choice, perhaps drag, release.
//
// One owner per change. A gesture commits on release, and the click that the
// browser then makes is swallowed, or the label would toggle its checkbox as
// well. Touch, the keyboard and assistive technology are not handled here:
// they reach the checkbox's own change event. A finger that drags scrolls.
//
// Events: gestureAnchor = address; then, on release, selections if they
// changed; then gestureAnchor = null.

import {
  useCallback, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent,
} from 'react';
import type { Passage } from './types';

interface Gesture {
  passage: Passage;
  pointerId: number;
  from: number;
  to: number;
  /** What the choices become: a category, or null to clear. Fixed at the press. */
  value: string | null;
}

interface Options {
  passage: Passage;
  enabled: boolean;
  valueFor: (choice: number) => string | null;
  setAnchor: (choice: number | null) => void;
  commit: (from: number, to: number, value: string | null) => void;
}

// A pen's click can come in a later task than its release, so a timer of 0 is too short.
const CLICK_DELAY = 500;

const isLink = (target: EventTarget) => (target as Element).closest('a') !== null;

function choiceAt(container: Element, element: Element | null): number | null {
  const choice = element?.closest<HTMLElement>('[data-choice]');
  return choice && container.contains(choice) ? Number(choice.dataset.choice) : null;
}

export function useGesture({ passage, enabled, valueFor, setAnchor, commit }: Options) {
  // Handlers cannot wait for a render, so they read this and not the state.
  // `gestureAnchor` is only a record: one left in the store has no effect.
  const gesture = useRef<Gesture | null>(null);
  const swallowClicksUntil = useRef(0);

  // const [gesturePath, setGesturePath] = useFieldState(props, fields.gesturePath, []);
  // HACK/TODO: local until gesturePath is a batched field
  const [dragEnd, setDragEnd] = useState<number | null>(null); // useState-ok: see HACK above
  // END HACK

  const end = () => {
    gesture.current = null;
    setDragEnd(null);
    setAnchor(null);
  };

  // A gesture belongs to the passage it started on.
  useEffect(() => {
    if (gesture.current && (!enabled || gesture.current.passage !== passage)) end();
  });

  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    swallowClicksUntil.current = 0;
    const { target, currentTarget, pointerId, pointerType } = event;
    // Control-click opens the context menu on a Mac, and may have no release.
    if (!enabled || pointerType === 'touch' || !event.isPrimary || event.button !== 0 || event.ctrlKey) return;
    const from = choiceAt(currentTarget, target as Element);
    if (from === null || isLink(target)) return;
    // Else a drag that leaves the passage or the window has no release here.
    currentTarget.setPointerCapture(pointerId);
    swallowClicksUntil.current = Infinity;
    gesture.current = { passage, pointerId, from, to: from, value: valueFor(from) };
    setDragEnd(from);
    setAnchor(from);
  };

  const gestureOf = ({ pointerId }: PointerEvent) => (gesture.current?.pointerId === pointerId ? gesture.current : null);

  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const current = gestureOf(event);
    if (!current) return;
    // Captured events all have the passage as target.
    const to = choiceAt(event.currentTarget, document.elementFromPoint(event.clientX, event.clientY));
    // Between choices, or outside: the last one reached counts.
    if (to === null || to === current.to) return;
    current.to = to;
    setDragEnd(to);
  };

  const onPointerUp = (event: PointerEvent) => {
    // Also after a cancelled gesture, whose click must not select anything either.
    if (swallowClicksUntil.current) swallowClicksUntil.current = event.timeStamp + CLICK_DELAY;
    const current = gestureOf(event);
    if (!current) return;
    commit(current.from, current.to, current.value);
    end();
  };

  const onPointerCancel = (event: PointerEvent) => {
    if (gestureOf(event)) end();
  };

  const onKeyDownCapture = (_: KeyboardEvent) => {
    // Space on a checkbox is a click too.
    swallowClicksUntil.current = 0;
  };

  const onClickCapture = (event: MouseEvent) => {
    const swallow = event.timeStamp < swallowClicksUntil.current && !isLink(event.target);
    swallowClicksUntil.current = 0;
    if (!swallow) return;
    event.preventDefault();
    // React takes a checkbox's click for a change, prevented or not.
    event.stopPropagation();
  };

  // On a touch screen a pen scrolls, like a finger, unless this is prevented.
  // React's own touch listeners are passive and cannot.
  const ref = useCallback((container: HTMLElement | null) => {
    const holdStill = (event: TouchEvent) => { if (gesture.current) event.preventDefault(); };
    container?.addEventListener('touchmove', holdStill, { passive: false });
    return () => container?.removeEventListener('touchmove', holdStill);
  }, []);

  return {
    /** What release would do now, or null if there is no gesture. */
    preview: dragEnd !== null && gesture.current ? { ...gesture.current, to: dragEnd } : null,
    containerProps: {
      ref, onPointerDown, onPointerMove, onPointerUp, onPointerCancel,
      onLostPointerCapture: onPointerCancel, onKeyDownCapture, onClickCapture,
    },
  };
}
