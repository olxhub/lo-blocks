// packages/shared/components/blocks/language-arts/TextSelection/testMount.ts
//
// Shared by the tests of the blocks: OLX through the real parser, store and
// event stream, and the pointer as a browser reports it.

import { fireEvent } from '@testing-library/react';
import * as lo_event from 'lo_event';
import { mountOLXString } from '@/integration/demoRenderHarness';
import { TEST_NS } from '@/lib/test-utils';

export const SOURCE_NAME = 'text-selection';

export const passage = (id: string, body: string, attributes = '') =>
  `<TextSelectionInput id="${id}" ${attributes}><![CDATA[Pick some.\n---\n${body}]]></TextSelectionInput>`;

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
  const choices = () => Array.from(container.querySelectorAll<HTMLElement>('[data-choice]'));
  const choice = (text: string) => choices().find(element => element.textContent === text)!;
  const box = (text: string) => choice(text).querySelector('input')!;
  return {
    ...mounted,
    key,
    events,
    choice,
    box,
    checked: () => choices().filter(element => element.querySelector('input')!.checked).map(e => e.textContent),
    stored: () => (reduxStore.getState() as any).application_state.component[key]?.selections,
    /** [field, value] of each write to the input's fields, in order. */
    writes: () => events.filter(e => e.id === key && e.field).map(e => [e.field, e[e.field]]),
    /** As if from another tab. */
    writeElsewhere: (field: string, value: unknown) => {
      const name = field.replace(/[A-Z]/g, letter => `_${letter}`).toUpperCase();
      lo_event.logEvent(`UPDATE_${name}`, {
        scope: 'component', id: key, field, [field]: value, ts: Date.now() + 1, actor: 'elsewhere',
      });
    },
  };
}

// jsdom has neither layout nor pointer capture, nor what a PointerEvent adds to a MouseEvent.
let under: Element | null = null;
export function installPointer() {
  window.PointerEvent = class extends MouseEvent {
    constructor(type: string, { pointerId, pointerType, isPrimary, ...init }: PointerEventInit = {}) {
      super(type, init);
      Object.assign(this, { pointerId, pointerType, isPrimary });
    }
  } as typeof PointerEvent;
  document.elementFromPoint = () => under;
  Element.prototype.setPointerCapture = () => {};
}

const MOUSE = { pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0 };

export const pointer = {
  down: (element: Element, options = {}) => fireEvent.pointerDown(element, { ...MOUSE, ...options }),
  /** While captured, the passage is the target, and the position says where. */
  move: (element: Element, over: Element | null) => {
    under = over;
    fireEvent.pointerMove(element.closest('[role="group"]')!, MOUSE);
  },
  up: (element: Element) => fireEvent.pointerUp(element.closest('[role="group"]')!, MOUSE),
  cancel: (element: Element) => fireEvent.pointerCancel(element.closest('[role="group"]')!, MOUSE),
};

/** A click with the mouse: a gesture, and then what the browser makes of it. */
export function clickWithMouse(element: Element) {
  pointer.down(element);
  pointer.up(element);
  fireEvent.click(element);
}
