// packages/shared/components/blocks/language-arts/TextSelection/testMount.ts
//
// Shared by the tests of the blocks: OLX through the real parser, store and
// event stream, and the pointer as a browser reports it.

import { fireEvent } from '@testing-library/react';
import * as lo_event from 'lo_event';
import { mountOLXString } from '@/integration/demoRenderHarness';
import { TEST_NS } from '@/lib/test-utils';

export const SOURCE_NAME = 'text-selection';

/** OLX for a TextSelectionInput with the prompt "Pick some." */
export const inputOlx = (id: string, body: string, attributes = '') =>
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
    writeElsewhere: (field: string, value: unknown, id = inputId) => {
      const name = field.replace(/[A-Z]/g, letter => `_${letter}`).toUpperCase();
      lo_event.logEvent(`UPDATE_${name}`, {
        scope: 'component', id: `${TEST_NS}/${id}`, field, [field]: value, ts: Date.now() + 1, actor: 'elsewhere',
      });
    },
  };
}

// jsdom has no layout, nor what a PointerEvent adds to a MouseEvent. The
// helpers find choices by [data-choice], as useGesture.ts does.
let pressed: Element | null = null;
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

export const pointer = {
  down: (element: Element, options = {}) => {
    under = element;
    const init = { ...MOUSE, ...options };
    pressed = init.button === 0 ? element : null;
    fireEvent.pointerDown(element, init);
  },
  move: (over: Element, options = {}) => {
    under = over;
    fireEvent.pointerMove(over, { ...MOUSE, ...options });
  },
  cancel: () => {
    pressed = null;
    fireEvent.pointerCancel(under, MOUSE);
  },
  /** And the click that a browser then makes, on what is around both elements. */
  up: () => {
    fireEvent.pointerUp(under, { ...MOUSE, buttons: 0 });
    let target: Element | null = pressed?.isConnected ? pressed : null;
    while (target && !target.contains(under)) target = target.parentElement;
    pressed = null;
    if (target) fireEvent.click(target);
  },
};

export function clickWithMouse(element: Element) {
  pointer.down(element);
  pointer.up();
}
