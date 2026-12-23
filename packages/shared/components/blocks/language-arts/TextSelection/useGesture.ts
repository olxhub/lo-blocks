// packages/shared/components/blocks/language-arts/TextSelection/useGesture.ts
//
// Selecting with a mouse: press on a choice, perhaps drag, release.
//
// Each change is made in one place. A release on the choice of the press is a
// click, which goes to the checkbox (_ChoiceControl.tsx). Any other release commits
// here; its click goes to an element around both choices, so to no label.
// Touch, a pen, the keyboard and assistive technology only ever reach the
// checkbox.
//
// Writes to fields: gestureAnchor = address; then, on release, selections if
// they changed; then gestureAnchor = null.

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type DragEvent, type PointerEvent as ReactPointerEvent } from 'react';
import type { Passage } from './types';

// The durable record of the anchor is the gestureAnchor field. It is here too
// because a handler cannot read a field that was written in the same task; the
// rest is not learner state.
interface Gesture {
  pointerId: number;
  /** Choice indices: where the press was, and the last choice the pointer reached. */
  from: number;
  to: number;
  /** What the choices become: a category, or null to clear. Fixed at the press. */
  category: string | null;
  /**
   * It ends in the next task: after the click, if one comes, and after a commit
   * is rendered, which would otherwise show the old marks in between.
   */
  released: boolean;
}

interface GestureOptions {
  passage: Passage;
  enabled: boolean;
  /** What a press on this choice makes it: see Gesture.category. */
  categoryOnPress: (choiceIndex: number) => string | null;
  /** Called with the choice of a press, and with null when the gesture is over. */
  setAnchor: (choiceIndex: number | null) => void;
  /** The arguments of marks.setRange. Called at most once, on release. */
  commit: (from: number, to: number, category: string | null) => void;
}

/** The index of the choice that `element` is in, or null. */
function choiceIndexAt(container: Element, element: Element | null): number | null {
  const label = element?.closest<HTMLElement>('[data-choice]');
  return label && container.contains(label) ? Number(label.dataset.choice) : null;
}

export function useGesture({ passage, enabled, categoryOnPress, setAnchor, commit }: GestureOptions) {
  const container = useRef<HTMLDivElement>(null);

  // const [gesturePath, setGesturePath] = useFieldState(props, fields.gesturePath, []);
  // HACK: the gesture is local state, so a drag in progress is neither logged
  // nor restored. The gestureAnchor field only records that there was one:
  // nothing reads it. (`useState-ok` is for blocks-lint, which forbids local
  // state in blocks.)
  // TODO(later): keep the choices that the pointer has passed in a field,
  // gesturePath. A write for every move is too many events; it waits for
  // fields that batch samples into one event, which the platform does not
  // have yet.
  const [gesture, setGesture] = useState<Gesture | null>(null); // useState-ok: see HACK above
  // END HACK

  const onPointerDown = ({ target, pointerId, pointerType, button, ctrlKey }: ReactPointerEvent) => {
    // Only a mouse: the browser captures other pointers, and sends the click
    // after a drag to the element that was pressed, which would toggle twice.
    // TODO(later): dragging with a pen.
    if (!enabled || pointerType !== 'mouse') return;
    // Control-click opens the context menu on a Mac, and may have no release.
    if (button !== 0 || ctrlKey) return;
    if (gesture && !gesture.released) return;
    const from = choiceIndexAt(container.current!, target as Element);
    if (from === null) return;
    setGesture({ pointerId, from, to: from, category: categoryOnPress(from), released: false });
    setAnchor(from);
  };

  // A press on text that the page has selected (Ctrl+A), or on an image, can
  // start the browser's own drag and drop, which cancels the pointer.
  const onDragStart = (event: DragEvent) => {
    if (gesture && !gesture.released) event.preventDefault();
  };

  const endGesture = useEffectEvent(() => {
    if (!gesture) return;
    setGesture(null);
    setAnchor(null);
  });

  // A gesture ends with the passage it started on, with the Mark view, and at
  // unmount. By value: equal content can come as another object. A layout
  // effect, so that no event comes between the change and the end.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the rule's version does not know effect events
  useLayoutEffect(() => () => endGesture(), [passage.text, passage.choices.length, enabled]);

  // No dependency list: at every render, so that the listeners see the current props.
  useEffect(() => {
    if (!gesture) return;
    if (gesture.released) {
      const timer = setTimeout(() => endGesture());
      return () => clearTimeout(timer);
    }

    // Kept here too, as a release can come before the last move is rendered.
    let { to } = gesture;
    const under = ({ clientX, clientY }: PointerEvent) =>
      choiceIndexAt(container.current!, document.elementFromPoint(clientX, clientY));
    const onMove = (event: PointerEvent) => {
      // Released where the page was not told, as under a system dialog.
      if (event.buttons === 0) {
        endGesture();
        return;
      }
      const reached = under(event);
      // Between choices, or outside: the last one reached counts.
      if (reached === null || reached === to) return;
      to = reached;
      setGesture({ ...gesture, to });
    };
    const onUp = (event: PointerEvent) => {
      const releasedOn = under(event);
      const end = releasedOn ?? to;
      if (releasedOn !== gesture.from) commit(gesture.from, end, gesture.category);
      setGesture({ ...gesture, to: end, released: true });
    };

    // On the window, as a drag may leave the passage.
    const listeners = new AbortController();
    const listen = (type: 'pointermove' | 'pointerup' | 'pointercancel', listener: (event: PointerEvent) => void) =>
      window.addEventListener(type, event => { if (event.pointerId === gesture.pointerId) listener(event); },
        { signal: listeners.signal });
    listen('pointermove', onMove);
    listen('pointerup', onUp);
    listen('pointercancel', () => endGesture());
    return () => listeners.abort();
  });

  return {
    /** What release would do now. */
    gesture,
    containerProps: { ref: container, onPointerDown, onDragStart },
  };
}
