// packages/shared/components/blocks/language-arts/TextSelection/useDragSelection.ts
//
// A React hook that lets the learner select several SelectableSpans with
// one mouse drag: press on one SelectableSpan, move across others, release.
// (Terms: model.ts.) Every SelectableSpan from the first to the last then
// gets what a click would have given the first: selected if the first was
// not selected, cleared if the first was selected.
//
// A gesture starts with a press on a SelectableSpan and can end in two ways.
//
//   Released on another SelectableSpan
//     This hook commits the whole range in one edit. The browser's click
//     event goes to an element that contains both SelectableSpans, so no
//     checkbox sees it.
//
//   Released on the same SelectableSpan
//     That is an ordinary click. This hook writes no StoredSelection; the
//     browser's click reaches the checkbox (_SelectableControl.tsx), which
//     toggles as it would for the keyboard. Committing here as well would
//     toggle twice.
//
// Only a mouse drags. Touch, a pen, the keyboard and assistive technology
// reach the checkboxes directly and never start a gesture.
//
// What is written, in order: the field `gestureAnchor` at the press, then the
// StoredSelection if the release changed it, then `gestureAnchor` cleared. That order
// comes from the order of the browser's events and never from a timer.

import {
  useEffect, useEffectEvent, useLayoutEffect, useRef, useState,
  type DragEvent, type PointerEvent as ReactPointerEvent,
} from 'react';
import type { Category, Passage, SelectableSpanIndex } from './model';

/** A gesture in progress. */
interface Gesture {
  /** The pointer that pressed. Events from any other pointer are ignored. */
  pointerId: number;
  /** The SelectableSpan that was pressed, and the last one the pointer has reached. */
  from: SelectableSpanIndex;
  to: SelectableSpanIndex;
  /**
   * What the range will become on release: this Category, or cleared if null.
   * Decided at the press, from the pressed SelectableSpan, and fixed for the
   * gesture.
   */
  category: Category | null;
  /**
   * True between a release on the pressed SelectableSpan and the click event
   * that follows it. The gesture is kept until then so that the anchor is cleared
   * after the checkbox has toggled.
   */
  released: boolean;
}

interface GestureOptions {
  passage: Passage;
  /** False when the learner cannot change what is selected: no gesture can start, and one in progress ends. */
  enabled: boolean;
  /** What a press on this SelectableSpan should do to it: a Category, or null to clear. */
  categoryOnPress: (selectableSpanIndex: SelectableSpanIndex) => string | null;
  /** Called with the pressed SelectableSpan when a gesture starts, and with null when it ends. */
  setAnchor: (selectableSpanIndex: SelectableSpanIndex | null) => void;
  /**
   * Called at most once per gesture, on a release away from the pressed
   * SelectableSpan. The arguments are those of selection.setRange().
   */
  commit: (from: SelectableSpanIndex, to: SelectableSpanIndex, category: Category | null) => void;
}

/** The SelectableSpan that a DOM element is in, if it is one of this Passage's. */
function selectableSpanIndexAt(container: Element, element: Element | null): SelectableSpanIndex | null {
  const label = element?.closest<HTMLElement>('[data-selectable]');
  if (!label || !container.contains(label)) return null;
  // The cast is safe: _SelectableControl.tsx wrote the attribute from a SelectableSpanIndex.
  return Number(label.dataset.selectable) as SelectableSpanIndex;
}

/**
 * Returns the gesture in progress, for the preview, and the props to spread
 * on the element that contains the DisplayText.
 */
export function useDragSelection({ passage, enabled, categoryOnPress, setAnchor, commit }: GestureOptions) {
  const container = useRef<HTMLDivElement>(null);

  // HACK: the gesture is local state and not a field, against this block's
  // rule that interaction state is in fields. A field would write one event
  // for every SelectableSpan a drag crosses. Whether that is too many has not been
  // measured, and the platform has no field yet that batches them.
  //
  // What that costs. The log has the press (gestureAnchor), the StoredSelection if the
  // release changed it, and the end (gestureAnchor null). It does not have
  // the path of the drag, so an analyst cannot recover what the learner swept
  // across before releasing, and a replay shows no preview. The StoredSelection itself
  // replays exactly: the release writes it whole, and only the preview is
  // derived from this state.
  //
  // TODO(later): a `gesturePath` field (commented out in TextSelectionInput.ts)
  // closes the hole, and this state becomes a read of it. That needs a field
  // that batches many samples into one event. A stateField with an encoder
  // (lib/state/encode.ts) looks like one; it has not been tried here.
  const [gesture, setGesture] = useState<Gesture | null>(null); // useState-ok: see HACK above
  // END HACK

  const onPointerDown = ({ target, pointerId, pointerType, button, ctrlKey }: ReactPointerEvent) => {
    // Only a mouse. The browser captures touch and pen pointers, so the click
    // after a drag would go to the pressed SelectableSpan and toggle it a
    // second time.
    // TODO(later): dragging with a pen.
    if (!enabled || pointerType !== 'mouse') return;
    // The main button only. Control-click opens the context menu on a Mac, and
    // may never send a release.
    if (button !== 0 || ctrlKey) return;
    // One gesture at a time.
    if (gesture && !gesture.released) return;
    const from = selectableSpanIndexAt(container.current!, target as Element);
    if (from === null) return;
    setGesture({ pointerId, from, to: from, category: categoryOnPress(from), released: false });
    setAnchor(from);
  };

  // Pressing on text that is selected in the browser's sense (after Ctrl+A),
  // or on an image, can start the browser's own drag and drop, which cancels
  // the pointer. During a gesture that is prevented.
  const onDragStart = (event: DragEvent) => {
    if (gesture && !gesture.released) event.preventDefault();
  };

  // Ends whatever gesture is in progress. An effect event, because the cleanup
  // below runs long after the render that created it, and must see the
  // gesture of the latest render.
  const endGesture = useEffectEvent(() => {
    if (!gesture) return;
    setGesture(null);
    setAnchor(null);
  });

  // A gesture is abandoned when the DisplayText changes, when the learner
  // can no longer change what is selected, and at unmount: the gesture's
  // SelectableSpanIndex values no longer mean anything.
  //
  // The dependencies compare the Passage by its DisplayText, not by identity, since
  // an equal Passage can arrive as a new object. It is a layout effect so
  // that no pointer event can arrive between the change and the gesture's end.
  //
  // The lint rule is disabled because eslint-plugin-react-hooks 5.2 does not
  // know effect events (6.1 does). It asks for endGesture in the dependency
  // list, where an effect event must not be.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => () => endGesture(), [passage.displayText, passage.selectableSpans.length, enabled]);

  // The window listeners for the gesture in its current state. They are
  // replaced at every render of the block, because `commit` and `setAnchor`
  // are new functions each time.
  useEffect(() => {
    if (!gesture) return;
    const listeners = new AbortController();
    const { signal } = listeners;
    // Removes the listeners at once, so that an event arriving before the next
    // render cannot end the gesture a second time.
    const end = () => {
      listeners.abort();
      setGesture(null);
      setAnchor(null);
    };
    if (gesture.released) {
      // Released on the pressed SelectableSpan: wait for the click. It reaches the
      // window after the checkbox has toggled, and then the gesture ends. If
      // any other input arrives first, no click is coming, and the gesture
      // ends there. Those listeners capture, so that a new press ends this
      // gesture before onPointerDown starts the next.
      window.addEventListener('click', end, { signal });
      for (const instead of ['pointerdown', 'pointermove', 'keydown']) {
        window.addEventListener(instead, end, { signal, capture: true });
      }
      return () => listeners.abort();
    }

    // The last SelectableSpan reached. Also in gesture.to, but a release can arrive
    // before the render that follows the last move, so the latest is kept here.
    let { to } = gesture;
    const under = ({ clientX, clientY }: PointerEvent) =>
      selectableSpanIndexAt(container.current!, document.elementFromPoint(clientX, clientY));
    const onMove = (event: PointerEvent) => {
      // No button is down, so the release happened where the page could not
      // see it, such as over a system dialog.
      if (event.buttons === 0) {
        end();
        return;
      }
      const reached = under(event);
      // Over a gap between SelectableSpans, or outside the DisplayText: the range
      // still ends at the last SelectableSpan reached.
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

    // Listeners go on the window, because a drag may leave the DisplayText.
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
    /** The gesture in progress, or null. The caller draws its preview from it. */
    gesture,
    containerProps: { ref: container, onPointerDown, onDragStart },
  };
}
