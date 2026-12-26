// packages/shared/components/blocks/language-arts/TextSelection/testMount.ts
//
// Shared by the tests of the blocks: OLX through the real parser, store and
// event stream, and the pointer as a browser reports it.

import { fireEvent } from '@testing-library/react';
import * as lo_event from 'lo_event';
import { mountOLXString } from '@/integration/demoRenderHarness';
import { TEST_NS } from '@/lib/test-utils';
import { fingerprintOf } from './selection';
import type { Passage } from './model';

export const SOURCE_NAME = 'text-selection';

/** OLX for a TextSelectionInput with the prompt "Pick some." */
export const inputOlx = (id: string, body: string, attributes = '') =>
  `<TextSelectionInput id="${id}" ${attributes}><![CDATA[Pick some.\n---\n${body}]]></TextSelectionInput>`;

/** A StoredSelection made on this text: what the field `selection` then holds. */
export const answerOn = (displayText: string, spans: unknown) =>
  ({ spans, fingerprint: fingerprintOf({ displayText } as Passage) });

// The store outlives each test, so every test uses its own id.
export async function mount(olx: string, inputId: string) {
  const events: any[] = [];
  const mounted = await mountOLXString(olx, {
    sourceName: SOURCE_NAME,
    logEvent: ((event: string, payload: any) => {
      events.push({ event, ...payload });
      lo_event.logEvent(event, payload);
    }) as typeof lo_event.logEvent,
  });
  const { container, reduxStore } = mounted;
  const key = `${TEST_NS}/${inputId}`;
  const selectableSpans = () => Array.from(container.querySelectorAll<HTMLElement>('[data-selectable]'));
  const selectable = (text: string) => selectableSpans().find(element => element.textContent === text)!;
  const box = (text: string) => selectable(text).querySelector('input')!;
  const stored = () => (reduxStore.getState() as any).application_state.component[key]?.selection;
  return {
    ...mounted,
    key,
    events,
    selectable,
    box,
    checked: () => selectableSpans()
      .filter(element => element.querySelector('input')!.checked)
      .map(element => element.textContent),
    /** The whole value of the field `selection`. */
    stored,
    /** Its spans alone, for tests of what is selected. */
    spans: () => stored()?.spans,
    /**
     * [field, value] of each write to the input's fields, in order. For
     * `selection` the value is its spans alone.
     */
    writes: () => events.filter(e => e.id === key && e.field)
      .map(e => [e.field, e.field === 'selection' ? e.selection.spans : e[e.field]]),
    /** As if from another tab. */
    writeElsewhere: (field: string, value: unknown, id = inputId) => {
      const name = field.replace(/[A-Z]/g, letter => `_${letter}`).toUpperCase();
      lo_event.logEvent(`UPDATE_${name}`, {
        scope: 'component',
        id: `${TEST_NS}/${id}`,
        field,
        [field]: value,
        ts: Date.now() + 1,
        actor: 'elsewhere',
      });
    },
  };
}

// jsdom has no layout, nor what a PointerEvent adds to a MouseEvent. The
// helpers find SelectableSpans by [data-selectable], as useDragSelection.ts does.
let under: Element = document.body;
export function installPointer() {
  window.PointerEvent = class extends MouseEvent {
    constructor(type: string, { pointerId, pointerType, isPrimary, ...init }: PointerEventInit = {}) {
      super(type, init);
      Object.assign(this, { pointerId, pointerType, isPrimary });
    }
  } as typeof PointerEvent;
  document.elementFromPoint = () => under;
}

const MOUSE = { pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: 1 };

/** By pointerId: what each pointer that is down was pressed on, and as what. */
const presses = new Map<number, { element: Element; init: typeof MOUSE }>();

/** Fires an event of a pointer, by default the mouse, over an element. */
function fire(
  type: 'pointerMove' | 'pointerUp' | 'pointerCancel', over: Element, options: Partial<typeof MOUSE>,
) {
  under = over;
  const press = presses.get(options.pointerId ?? MOUSE.pointerId);
  const init = { ...MOUSE, ...press?.init, ...options };
  // A browser captures every pointer but a mouse: its events go to what was pressed.
  const captured = press && init.pointerType !== 'mouse';
  fireEvent[type](captured ? press.element : over, init);
  return { press, captured };
}

/** `options` say which pointer it is, if not the mouse; after down(), its pointerId is enough. */
export const pointer = {
  down: (element: Element, options: Partial<typeof MOUSE> = {}) => {
    under = element;
    const init = { ...MOUSE, ...options };
    presses.set(init.pointerId, { element, init });
    fireEvent.pointerDown(element, init);
  },
  move: (over: Element, options: Partial<typeof MOUSE> = {}) => {
    fire('pointerMove', over, options);
  },
  cancel: (options: Partial<typeof MOUSE> = {}) => {
    const { press } = fire('pointerCancel', under, options);
    if (press) presses.delete(press.init.pointerId);
  },
  /**
   * Released over `over`, by default where the last event was. Returns what the
   * click that a browser then makes is on, if anything: what was pressed if the
   * pointer was captured, and otherwise what is around both elements.
   */
  release: (over: Element = under, options: Partial<typeof MOUSE> = {}): Element | null => {
    const { press, captured } = fire('pointerUp', over, { buttons: 0, ...options });
    if (!press) return null;
    presses.delete(press.init.pointerId);
    if (press.init.button !== 0 || !press.element.isConnected) return null;
    let target: Element | null = press.element;
    while (!captured && target && !target.contains(over)) target = target.parentElement;
    return target;
  },
  /** Released, and then the click. */
  up: (over?: Element, options?: Partial<typeof MOUSE>) => {
    const target = pointer.release(over, options);
    if (target) fireEvent.click(target);
  },
};

export function clickWithMouse(element: Element) {
  pointer.down(element);
  pointer.up();
}
