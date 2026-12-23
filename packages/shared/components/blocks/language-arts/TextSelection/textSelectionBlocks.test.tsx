// @vitest-environment jsdom
// packages/shared/components/blocks/language-arts/TextSelection/textSelectionBlocks.test.tsx
//
// The blocks through the real parser, store and event stream.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, waitFor } from '@testing-library/react';
import * as lo_event from 'lo_event';
import { mountOLXString } from '@/integration/demoRenderHarness';
import { BLOCK_REGISTRY } from '@/components/blockRegistry';
import { preloadBlockComponents } from '@/lib/blocks/loader/componentLoader';
import { parseOLX } from '@/lib/content/parseOLX';
import { replayToEvent } from '@/lib/replay';
import { InMemoryStorageProvider } from '@/lib/storage/lofs/providers/memory';
import { TEST_NS } from '@/lib/test-utils';
import { toMemoryRef } from '@/lib/types/storage';

beforeAll(async () => {
  await preloadBlockComponents(Object.values(BLOCK_REGISTRY));
}, 60_000);
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const NAME = 'text-selection';

// The store outlives each test, so every test uses its own id.
async function mount(olx: string, inputId: string) {
  const events: any[] = [];
  const mounted = await mountOLXString(olx, {
    sourceName: NAME,
    logEvent: ((event: string, payload: any) => {
      events.push({ event, ...payload });
      lo_event.logEvent(event, payload);
    }) as typeof lo_event.logEvent,
  });
  const { container, reduxStore } = mounted;
  const key = `${TEST_NS}/${inputId}`;
  return {
    ...mounted,
    key,
    events,
    unit: (text: string) => Array.from(container.querySelectorAll<HTMLElement>('[data-unit]'))
      .find(element => element.textContent === text)!,
    pressed: () => Array.from(container.querySelectorAll('[aria-pressed="true"]')).map(e => e.textContent),
    stored: () => (reduxStore.getState() as any).application_state.component[key]?.selections,
  };
}

const passage = (id: string, body: string, attributes = '') =>
  `<TextSelectionInput id="${id}" ${attributes}><![CDATA[Pick some.\n---\n${body}]]></TextSelectionInput>`;

const press = (key: string, options = {}) => fireEvent.keyDown(document.activeElement!, { key, ...options });

describe('structure', () => {
  it('renders the document tree, with each unit one button', async () => {
    const { container, getByRole } = await mount(passage('doc', [
      '# Tides', 'The *sea rises. § It* falls![moon](moon.png).', '- Spring', '  1. Neap', '> Quoted'].join('\n'),
    'unit="sentence"'), 'doc');

    expect(getByRole('group', { name: 'Pick some.' })).toBeTruthy();
    expect(getByRole('heading', { level: 3 }).textContent).toBe('Tides');
    // Emphasis crossing a unit boundary is split; the units are not.
    const [rises, falls] = Array.from(container.querySelectorAll('p [role="button"]'));
    expect(rises.innerHTML).toBe('The <em>sea rises.</em>');
    expect(falls.innerHTML).toMatch(/^<em>It<\/em> falls<img [^>]*alt="moon"[^>]*>\.$/);
    expect(container.querySelector('ul > li > ol > li')!.textContent).toBe('Neap');
    expect(container.querySelector('blockquote')!.textContent).toBe('Quoted');
    expect(container.querySelectorAll('[role="button"][tabindex="0"]')).toHaveLength(1);
  });
});

describe('selecting', () => {
  it('toggles by click, stores canonical values and derives text', async () => {
    const olx = `<Vertical id="clicks_page">${passage('clicks', 'The big dog, asleep.')}
      <Markdown>Chosen: {{@clicks.selectedSegments.join(' / ')}}.</Markdown></Vertical>`;
    const { container, unit, stored, pressed, getByRole } = await mount(olx, 'clicks');

    fireEvent.click(unit('dog'));
    await waitFor(() => expect(stored()).toEqual([2]));
    fireEvent.click(unit('The'));
    await waitFor(() => expect(stored()).toEqual([0, 2]));
    await waitFor(() => expect(container.textContent).toContain('Chosen: The / dog.'));
    fireEvent.click(unit('asleep'));
    await waitFor(() => expect(container.textContent).toContain('Chosen: The / dog, asleep.'));
    expect(pressed()).toEqual(['The', 'dog', 'asleep']);
    expect(getByRole('status').textContent).toBe('Selected: 3');
    fireEvent.click(unit('The'));
    await waitFor(() => expect(stored()).toEqual([2, 3]));
  });

  it('writes one full value per change, none without a change, and replays', async () => {
    const { unit, stored, events, key } = await mount(passage('replayed', 'One two three.'), 'replayed');
    unit('One').focus();
    press('ArrowRight', { shiftKey: true });
    await waitFor(() => expect(stored()).toEqual([0, 1]));
    press('ArrowLeft', { shiftKey: true }); // already selected
    fireEvent.click(unit('three'));
    await waitFor(() => expect(stored()).toEqual([0, 1, 2]));
    fireEvent.click(unit('One'));
    await waitFor(() => expect(stored()).toEqual([1, 2]));

    const writes = events.filter(e => e.event === 'UPDATE_SELECTIONS');
    expect(writes.map(e => e.selections)).toEqual([[0, 1], [0, 1, 2], [1, 2]]);
    expect((replayToEvent(writes).component as any)[key].selections).toEqual(stored());
  });

  it('leaves the selection alone while the learner copies text', async () => {
    const { unit, events } = await mount(passage('copying', 'One two.'), 'copying');
    window.getSelection()!.selectAllChildren(unit('One'));
    fireEvent.click(unit('One'));
    window.getSelection()!.removeAllRanges();
    expect(events.filter(e => e.event === 'UPDATE_SELECTIONS')).toEqual([]);
  });
});

describe('keyboard', () => {
  it('moves one tab stop with the arrows, and toggles with Space and Enter', async () => {
    const { container, unit, stored } = await mount(passage('keys', 'One two three.'), 'keys');
    unit('One').focus();
    press('ArrowLeft');
    expect(document.activeElement).toBe(unit('One'));
    press('ArrowRight');
    expect(document.activeElement).toBe(unit('two'));
    expect(Array.from(container.querySelectorAll('[data-unit][tabindex="0"]'))).toEqual([unit('two')]);
    press(' ');
    await waitFor(() => expect(unit('two').getAttribute('aria-pressed')).toBe('true'));
    press('End');
    press('Enter');
    await waitFor(() => expect(stored()).toEqual([1, 2]));
    press('Home');
    expect(document.activeElement).toBe(unit('One'));
  });

  it('follows the screen in right-to-left text', async () => {
    const { unit } = await mount(passage('rtl', 'הילדה קוראת ספר.'), 'rtl');
    // jsdom does not resolve dir="auto".
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({ direction: 'rtl' } as CSSStyleDeclaration);
    unit('הילדה').focus();
    press('ArrowLeft');
    expect(document.activeElement).toBe(unit('קוראת'));
    press('ArrowRight');
    expect(document.activeElement).toBe(unit('הילדה'));
  });

  it('does not extend a selection of sentences', async () => {
    const { unit, events } = await mount(passage('sentences', 'One. § Two.', 'unit="sentence"'), 'sentences');
    unit('One.').focus();
    press('ArrowRight', { shiftKey: true });
    expect(document.activeElement).toBe(unit('Two.'));
    expect(events.filter(e => e.event === 'UPDATE_SELECTIONS')).toEqual([]);
  });
});

it('shows but does not change a read-only selection', async () => {
  const olx = `<Vertical id="ro_page">${passage('ro', 'One two.')}<Use ref="ro" readonly="true"/></Vertical>`;
  const { container, unit } = await mount(olx, 'ro');
  fireEvent.click(unit('two'));
  await waitFor(() => expect(container.querySelector('mark')?.textContent).toBe('two'));
  const [, readonly] = Array.from(container.querySelectorAll('[role="group"]'));
  expect(readonly.querySelectorAll('[role="button"], [tabindex]')).toHaveLength(0);
  fireEvent.click(readonly.querySelector('mark')!);
  expect(unit('two').getAttribute('aria-pressed')).toBe('true');
});

describe('SimpleTextSelection', () => {
  const simple = (id: string, attributes: string) => `<SimpleTextSelection id="${id}" ${attributes}>
Pick the verb.
---
Dogs [bark] loudly.
---
all: Yes.
: Look for the action.
</SimpleTextSelection>`;

  it('grades immediately, softening a wrong answer while selecting', async () => {
    const { container, unit, pressed, queryByText } = await mount(simple('live', ''), 'live_input');
    expect(queryByText(/^Check/)).toBeNull();
    fireEvent.click(unit('Dogs'));
    await waitFor(() => expect(container.textContent).toContain('Look for the action.'));
    expect(container.textContent).not.toContain('❌');
    fireEvent.click(unit('Dogs'));
    await waitFor(() => expect(pressed()).toEqual([]));
    fireEvent.click(unit('bark'));
    await waitFor(() => expect(container.textContent).toContain('Yes.'));
    expect(container.textContent).toContain('✅');
  });

  it('reveals the answer in selfcheck mode, in text and in the passage', async () => {
    const { container, getByText } = await mount(simple('self', 'mode="selfcheck" title="Verbs"'), 'self_input');
    fireEvent.click(getByText('Show Answer'));
    await waitFor(() => expect(container.querySelector('.lo-text-selection__answer')?.textContent).toContain('bark'));
    expect(container.querySelector('.lo-text-selection--answer')!.textContent).toBe('bark');
  });

  it('passes problem attributes on', async () => {
    const { idMap } = await parseOLX(
      simple('opts', 'mode="graded" title="Verbs" maxAttempts="2" showanswer="never"'), [toMemoryRef(NAME)], undefined, TEST_NS);
    const entry = (id: string) => Object.values((idMap as any)[`${TEST_NS}/${id}`])[0] as any;
    expect(entry('opts_problem').attributes)
      .toEqual({ id: 'opts_problem', grade: 'submit', title: 'Verbs', maxAttempts: '2', showanswer: 'never' });
    expect(entry('opts_grader').attributes).toMatchObject({ gradeMode: 'submit' });
  });
});

describe('src=', () => {
  // .md, since loading does not depend on the extension.
  const files = new InMemoryStorageProvider({ 'verbs.md': 'Pick the verb.\n---\nDogs [bark].' });
  const load = (olx: string) => parseOLX(olx, [toMemoryRef(NAME)], files, TEST_NS);

  it('reads the passage from a file', async () => {
    const { idMap, errors } = await load('<TextSelectionInput id="file" src="verbs.md"/>');
    expect(errors).toEqual([]);
    const [entry] = Object.values((idMap as any)[`${TEST_NS}/file`]) as any[];
    expect(entry.kids.parsed.text).toBe('Dogs bark.');
  });

  it('refuses a file and inline text together', async () => {
    const { errors } = await load('<TextSelectionInput id="both" src="verbs.md">Pick.\n---\nCats purr.</TextSelectionInput>');
    expect(errors.map(e => e.message).join()).toContain('Use one or the other');
  });
});

describe('authoring errors', () => {
  const errorsIn = async (olx: string) =>
    (await parseOLX(olx, [toMemoryRef(NAME)], undefined, TEST_NS)).errors.map(e => e.message).join('\n');

  it.each(['TextSelectionInput', 'SimpleTextSelection'])('%s names the block, line and text', async tag => {
    const message = await errorsIn(`<${tag} id="bad">Pick.\n---\nThe [dog sat.</${tag}>`);
    expect(message).toContain(`<${tag} id="${TEST_NS}/bad">`);
    expect(message).toMatch(/Line 3: .*\n.*The \[dog sat\./);
  });

  it('reports warnings but keeps the block', async () => {
    const { container } = await mount(passage('warned', 'One § two.'), 'warned');
    expect(container.querySelectorAll('[data-unit]')).toHaveLength(2);
    expect(await errorsIn(passage('warned', 'One § two.'))).toContain('unit="sentence"');
  });

  it('explains removed attributes', async () => {
    expect(await errorsIn(passage('old', 'One.', 'separatorRegexp="§" separatorHidden="true"')))
      .toContain('unit="sentence"');
  });

  it('shows the error in place of the block', async () => {
    const { container } = await mount(passage('broken', 'The [dog sat.'), 'broken');
    expect(container.querySelector('.lo-display-error')?.textContent).toContain('The [dog sat.');
  });
});
