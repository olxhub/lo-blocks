// packages/shared/components/blocks/language-arts/TextSelection/useGesture.ts
//
// Selecting with a mouse: press on a choice, perhaps drag, release.
//
// A release on the choice of the press is a click, which goes to the checkbox
// (_ChoiceControl.tsx). Any other release commits here; its click goes to an
// element around both choices, so to no label. Touch, a pen, the keyboard and
// assistive technology only ever reach the checkbox.
//
// The order of the writes: the anchor, then the answer if it changed, then the
// anchor cleared. It follows from the order of the events, never from a timer.

import {
  useEffect, useEffectEvent, useLayoutEffect, useRef, useState,
  type DragEvent, type PointerEvent as ReactPointerEvent,
} from 'react';
import type { ChoiceIndex, Passage } from './types';

interface Gesture {
  pointerId: number;
  /** Where the press was, and the last choice the pointer reached. */
  from: ChoiceIndex;
  to: ChoiceIndex;
  /** What the choices become: a category, or null to clear. Fixed at the press. */
  category: string | null;
  /** Released on the choice of the press: the click is still to come. */
  released: boolean;
}

interface GestureOptions {
  passage: Passage;
  enabled: boolean;
  categoryOnPress: (choiceIndex: ChoiceIndex) => string | null;
  /** Called with the choice of a press, and with null when the gesture is over. */
  setAnchor: (choiceIndex: ChoiceIndex | null) => void;
  /** The arguments of marks.setRange. Called at most once, on release. */
  commit: (from: ChoiceIndex, to: ChoiceIndex, category: string | null) => void;
}

function choiceIndexAt(container: Element, element: Element | null): ChoiceIndex | null {
  const label = element?.closest<HTMLElement>('[data-choice]');
  if (!label || !container.contains(label)) return null;
  // A cast: _ChoiceControl.tsx wrote the attribute from a ChoiceIndex.
  return Number(label.dataset.choice) as ChoiceIndex;
}

export function useGesture({ passage, enabled, categoryOnPress, setAnchor, commit }: GestureOptions) {
  const container = useRef<HTMLDivElement>(null);

  // HACK: the gesture is local state, not a field. The log has the press
  // (gestureAnchor), the answer if the release changed it, and the end
  // (gestureAnchor null); it does not have the path of the drag. So an analyst
  // cannot recover what the learner swept across before releasing, and a
  // replay shows no preview. The answer itself replays exactly: the release
  // writes it whole, and nothing is derived from this state but the preview.
  // TODO(later): the gesturePath field that is commented out in
  // TextSelectionInput.ts closes that hole, and this state then becomes a read
  // of it. It needs a field that batches samples into one event: a stateField
  // with an encoder (lib/state/encode.ts) looks like one, and is not tried here.
  const [gesture, setGesture] = useState<Gesture | null>(null); // useState-ok: see HACK above
  // END HACK

  const onPointerDown = ({ target, pointerId, pointerType, button, ctrlKey }: ReactPointerEvent) => {
    // Only a mouse: other pointers are captured, so the click after a drag
    // goes to the element that was pressed, which would toggle twice.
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

  // A press on selected text (Ctrl+A) or an image can start the browser's
  // drag and drop, which cancels the pointer.
  const onDragStart = (event: DragEvent) => {
    if (gesture && !gesture.released) event.preventDefault();
  };

  // An effect event: the cleanup below runs long after the render that made
  // it, and has to end the gesture of the latest one.
  const endGesture = useEffectEvent(() => {
    if (!gesture) return;
    setGesture(null);
    setAnchor(null);
  });

  // A gesture ends with its passage, with the Mark view, and at unmount. By
  // value: equal content can come as another object. A layout effect, so that
  // no event comes between the change and the end.
  // eslint-plugin-react-hooks 5.2 does not know effect events (6.1 does): it
  // asks for endGesture in the list, where an effect event must not be.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => () => endGesture(), [passage.text, passage.choices.length, enabled]);

  // The listeners of the gesture as it is now. `commit` and `setAnchor` are
  // new functions at every render of the block, and so are the listeners.
  useEffect(() => {
    if (!gesture) return;
    const listeners = new AbortController();
    const { signal } = listeners;
    // Once: an event that comes before the end is rendered finds no listener.
    const end = () => {
      listeners.abort();
      setGesture(null);
      setAnchor(null);
    };
    if (gesture.released) {
      // The click reaches the window after the checkbox has changed. Other input
      // first means that no click is coming. Capturing, so that a press ends
      // this gesture before it starts the next.
      window.addEventListener('click', end, { signal });
      for (const instead of ['pointerdown', 'pointermove', 'keydown']) {
        window.addEventListener(instead, end, { signal, capture: true });
      }
      return () => listeners.abort();
    }

    // Kept here too, as a release can come before the last move is rendered.
    let { to } = gesture;
    const under = ({ clientX, clientY }: PointerEvent) =>
      choiceIndexAt(container.current!, document.elementFromPoint(clientX, clientY));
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
      const releasedOn = under(event);
      if (releasedOn === gesture.from) {
        setGesture({ ...gesture, to: releasedOn, released: true });
        return;
      }
      commit(gesture.from, releasedOn ?? to, gesture.category);
      end();
    };

    // On the window, as a drag may leave the passage.
    const listen = (
      type: 'pointermove' | 'pointerup' | 'pointercancel', listener: (event: PointerEvent) => void,
    ) => {
      const ofThisGesture = (event: PointerEvent) => {
        if (event.pointerId === gesture.pointerId) listener(event);
      };
      window.addEventListener(type, ofThisGesture, { signal });
    };
    listen('pointermove', onMove);
    listen('pointerup', onUp);
    listen('pointercancel', end);
    return () => listeners.abort();
  }, [gesture, commit, setAnchor]);

  return {
    /** What release would do now. */
    gesture,
    containerProps: { ref: container, onPointerDown, onDragStart },
  };
}
