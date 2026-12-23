// @vitest-environment jsdom
// packages/shared/components/blocks/language-arts/TextSelection/textSelectionInteraction.test.tsx
//
// Selecting: which events each action writes, in which order.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import { BLOCK_REGISTRY } from '@/components/blockRegistry';
import { preloadBlockComponents } from '@/lib/blocks/loader/componentLoader';
import { Choice } from './_Choice';
import { clickWithMouse, installPointer, mount, passage, pointer } from './testMount';

beforeAll(async () => {
  installPointer();
  await preloadBlockComponents(Object.values(BLOCK_REGISTRY));
}, 60_000);
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const settle = () => act(() => new Promise(resolve => { setTimeout(resolve, 20); }));

describe('checkbox', () => {
  // Space on a focused checkbox reaches the page as a click on it.
  it('toggles with one write, and no gesture', async () => {
    const { box, stored, writes } = await mount(passage('space', 'One two three.'), 'space');
    fireEvent.click(box('two'));
    await waitFor(() => expect(box('two').checked).toBe(true));
    fireEvent.click(box('two'));
    await waitFor(() => expect(stored()).toEqual([]));
    expect(writes()).toEqual([['selections', [{ span: 'two' }]], ['selections', []]]);
  });

  it('toggles by its label, as with a tap', async () => {
    const { choice, stored, writes } = await mount(passage('tap', 'One two.'), 'tap');
    pointer.down(choice('two'), { pointerType: 'touch' });
    fireEvent.click(choice('two').querySelector('span')!);
    await waitFor(() => expect(stored()).toEqual([{ span: 'two' }]));
    expect(writes()).toHaveLength(1);
  });

  it('keeps both of two changes made before the first is stored', async () => {
    const { box, stored } = await mount(passage('quick', 'One two three.'), 'quick');
    fireEvent.click(box('One'));
    fireEvent.click(box('three'));
    fireEvent.click(box('three'));
    fireEvent.click(box('two'));
    await waitFor(() => expect(stored()).toEqual([{ span: 'One two' }]));
  });

  it('is a tab stop for every choice, with a way past them', async () => {
    const { container, getByText } = await mount(passage('stops', 'One two.'), 'stops');
    const boxes = Array.from(container.querySelectorAll('input[type="checkbox"]'));
    expect(boxes.map(box => (box as HTMLElement).tabIndex)).toEqual([0, 0]);
    fireEvent.click(getByText('Skip the passage'));
    expect(boxes[1].compareDocumentPosition(document.activeElement!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });
});

describe('mouse', () => {
  it('click: anchor, selections, anchor; toggled once', async () => {
    const { choice, checked, writes } = await mount(passage('click', 'One two.'), 'click');
    clickWithMouse(choice('two').querySelector('span')!);
    await waitFor(() => expect(checked()).toEqual(['two']));
    clickWithMouse(choice('two').querySelector('input')!);
    await waitFor(() => expect(checked()).toEqual([]));
    await settle();
    expect(writes()).toEqual([
      ['gestureAnchor', 'two'], ['selections', [{ span: 'two' }]], ['gestureAnchor', null],
      ['gestureAnchor', 'two'], ['selections', []], ['gestureAnchor', null],
    ]);
  });

  it('drag: previews, writes once on release, also outside', async () => {
    const { choice, checked, writes } = await mount(passage('drag', 'One two three four.'), 'drag');
    pointer.down(choice('three'));
    pointer.move(choice('three'), choice('One'));
    pointer.move(choice('three'), choice('two'));
    expect(checked()).toEqual(['two', 'three']);
    pointer.move(choice('three'), document.body);
    expect(checked()).toEqual(['two', 'three']);
    expect(writes()).toEqual([['gestureAnchor', 'three']]);
    pointer.up(choice('three'));
    await waitFor(() => expect(checked()).toEqual(['two', 'three']));
    expect(writes().slice(1)).toEqual([['selections', [{ span: 'two three' }]], ['gestureAnchor', null]]);
  });

  it('drag from a selected choice clears', async () => {
    const { choice, stored, writes } = await mount(passage('clear', 'One two three.'), 'clear');
    pointer.down(choice('One'));
    pointer.move(choice('One'), choice('three'));
    pointer.up(choice('One'));
    await waitFor(() => expect(stored()).toEqual([{ span: 'One three' }]));
    pointer.down(choice('two'));
    pointer.move(choice('two'), choice('three'));
    pointer.up(choice('two'));
    await waitFor(() => expect(stored()).toEqual([{ span: 'One' }]));
    expect(writes()).toHaveLength(6);
  });

  it('release without a change writes only the anchor', async () => {
    const { choice, checked, writes, writeElsewhere } = await mount(passage('same', 'One two.'), 'same');
    pointer.down(choice('One'));
    // The same selection arrives from another tab.
    act(() => writeElsewhere('selections', [{ span: 'One' }]));
    await settle();
    pointer.up(choice('One'));
    await settle();
    expect(checked()).toEqual(['One']);
    expect(writes()).toEqual([['gestureAnchor', 'One'], ['gestureAnchor', null]]);
  });

  it.each(['pointerCancel', 'lostPointerCapture'] as const)('%s undoes the preview', async kind => {
    const { choice, checked, writes } = await mount(passage(kind, 'One two.'), kind);
    pointer.down(choice('One'));
    pointer.move(choice('One'), choice('two'));
    fireEvent[kind](choice('One').closest('[role="group"]')!, { pointerId: 1 });
    pointer.up(choice('One'));
    await settle();
    expect(checked()).toEqual([]);
    expect(writes()).toEqual([['gestureAnchor', 'One'], ['gestureAnchor', null]]);
  });

  it('leaves the keyboard alone after a drag whose click never came', async () => {
    const { choice, box, checked } = await mount(passage('after', 'One two three.'), 'after');
    pointer.down(choice('One'));
    pointer.up(choice('One'));
    await waitFor(() => expect(checked()).toEqual(['One']));
    fireEvent.keyDown(box('three'), { key: ' ' });
    fireEvent.click(box('three'));
    await waitFor(() => expect(checked()).toEqual(['One', 'three']));
  });

  it('ignores the other buttons', async () => {
    const { choice, writes } = await mount(passage('right', 'One two.'), 'right');
    pointer.down(choice('One'), { button: 2 });
    pointer.up(choice('One'));
    expect(writes()).toEqual([]);
  });

  it('covers no inert text between bracketed choices', async () => {
    const { choice, stored } = await mount(passage('inert', 'I [went] to the ~~right~~ {home}.', 'pick="bracketed"'), 'inert');
    pointer.down(choice('home'));
    pointer.move(choice('home'), choice('went'));
    pointer.up(choice('home'));
    await waitFor(() => expect(stored()).toEqual([{ span: 'went' }, { span: 'right' }, { span: 'home' }]));
  });
});

describe('a gesture ends with what it started on', () => {
  const essay = (id: string) => `<Vertical id="${id}_page"><TextArea id="${id}_essay"/>
    <TextSelectionInput id="${id}" target="${id}_essay"/></Vertical>`;

  it('when the passage changes', async () => {
    const { container, choice, writes, checked } = await mount(essay('moving'), 'moving');
    const write = (value: string) => fireEvent.change(container.querySelector('textarea')!, { target: { value } });
    write('One two.');
    await waitFor(() => expect(choice('two')).toBeTruthy());
    pointer.down(choice('two'));
    write('Zero one two.');
    await waitFor(() => expect(choice('Zero')).toBeTruthy());
    clickWithoutPress(choice('two'));
    await settle();
    expect(checked()).toEqual([]);
    expect(writes()).toEqual([['gestureAnchor', 'two'], ['gestureAnchor', null]]);
  });

  it('when marking ends', async () => {
    const { choice, writes, writeElsewhere } = await mount(passage('ending', 'One two.'), 'ending');
    const word = choice('One');
    pointer.down(word);
    act(() => writeElsewhere('mode', 'read'));
    await waitFor(() => expect(choice('One')).toBeUndefined());
    expect(writes()).toEqual([['gestureAnchor', 'One'], ['gestureAnchor', null]]);
  });

  /** The rest of a click whose press was earlier. */
  function clickWithoutPress(element: Element) {
    pointer.up(element);
    fireEvent.click(element);
  }
});

it('takes no notice of an anchor left in the store', async () => {
  const { choice, checked, stored, writeElsewhere, writes } = await mount(passage('stale', 'One two three.'), 'stale');
  act(() => writeElsewhere('gestureAnchor', 'One'));
  await settle();
  pointer.move(choice('three'), choice('three'));
  pointer.up(choice('three'));
  expect(checked()).toEqual([]);
  expect(writes()).toEqual([]);
  clickWithMouse(choice('three'));
  await waitFor(() => expect(stored()).toEqual([{ span: 'three' }]));
});

describe('links', () => {
  const LINKED = 'See [the guide](https://example.org/guide) now. § Or [this](JavaScript:alert).';

  it('stay links, and neither start a gesture nor lose their click', async () => {
    const { container, getByRole, writes } = await mount(passage('linked', LINKED, 'pick="between-cuts"'), 'linked');
    const link = getByRole('link', { name: 'the guide' });
    expect(link.getAttribute('href')).toBe('https://example.org/guide');
    expect(link.closest('label')).toBeNull();
    const clicked = vi.fn((event: Event) => { const { defaultPrevented } = event; event.preventDefault(); return defaultPrevented; });
    container.addEventListener('click', clicked);
    // A gesture just before must not swallow it.
    pointer.down(container.querySelector('[data-choice="1"]')!);
    pointer.up(container.querySelector('[data-choice="1"]')!);
    clickWithMouse(link);
    expect(clicked).toHaveReturnedWith(false);
    await settle();
    expect(writes().filter(([field]) => field === 'gestureAnchor')).toHaveLength(2);
  });

  it('have a checkbox beside them, named by the text', async () => {
    const { getByRole, stored } = await mount(passage('beside', LINKED, 'pick="between-cuts"'), 'beside');
    fireEvent.click(getByRole('checkbox', { name: 'See the guide now.' }));
    await waitFor(() => expect(stored()).toEqual([{ span: 'See now' }]));
  });

  it('are text if they could run a script', async () => {
    const { choice } = await mount(passage('unsafe', LINKED, 'pick="between-cuts"'), 'unsafe');
    expect(choice('Or this.').querySelector('a')).toBeNull();
    expect(choice('Or this.').tagName).toBe('LABEL');
  });

  // The first link is the one that skips the passage.
  it('are one tab stop when they are several words', async () => {
    const { getAllByRole } = await mount(passage('words', 'See [the “old” guide](guide.html).'), 'words');
    expect(getAllByRole('link').slice(1).map(link => [link.textContent, link.tabIndex]))
      .toEqual([['the', 0], ['old', -1], ['guide', -1]]);
  });
});

describe('categories', () => {
  const olx = (id: string) => passage(id, 'One two three four.', 'categories="claim, evidence"');
  const described = (box: HTMLElement) =>
    box.getAttribute('aria-describedby')?.split(' ').map(ref => document.getElementById(ref)!.textContent);

  it('are assigned to new selections, replace the old, and are shown in words', async () => {
    const { choice, box, getByRole, stored, writes } = await mount(olx('assign'), 'assign');
    expect(getByRole<HTMLInputElement>('radio', { name: 'claim' }).checked).toBe(true);
    clickWithMouse(choice('two'));
    await waitFor(() => expect(described(box('two'))).toEqual(['claim']));
    fireEvent.click(getByRole('radio', { name: 'evidence' }));
    await waitFor(() => expect(getByRole<HTMLInputElement>('radio', { name: 'evidence' }).checked).toBe(true));
    pointer.down(choice('One'));
    pointer.move(choice('One'), choice('three'));
    pointer.up(choice('One'));
    await waitFor(() => expect(stored()).toEqual([{ span: 'One three', category: 'evidence' }]));
    expect(described(box('two'))).toEqual(['evidence']);
    expect(writes().filter(([field]) => field === 'activeCategory')).toEqual([['activeCategory', 'evidence']]);
  });

  it('can be changed, and selections removed, in the list', async () => {
    const { box, getByRole, stored } = await mount(olx('list'), 'list');
    fireEvent.click(box('One'));
    fireEvent.click(box('two'));
    fireEvent.click(box('four'));
    await waitFor(() => expect(stored()).toHaveLength(2));
    const list = within(getByRole('group', { name: 'Your selections' }));
    fireEvent.change(list.getByRole('combobox', { name: 'Category of “One two”' }), { target: { value: 'evidence' } });
    await waitFor(() => expect(stored()).toEqual(
      [{ span: 'One two', category: 'evidence' }, { span: 'four', category: 'claim' }]));
    fireEvent.click(list.getByRole('button', { name: 'Remove “One two”' }));
    await waitFor(() => expect(stored()).toEqual([{ span: 'four', category: 'claim' }]));
    expect(document.activeElement).toBe(getByRole('group', { name: 'Your selections' }));
  });

  it('falls back to the first when the stored one is not declared', async () => {
    const { getByRole, writeElsewhere, box, stored } = await mount(olx('undeclared'), 'undeclared');
    act(() => writeElsewhere('activeCategory', 'gone'));
    await settle();
    expect(getByRole<HTMLInputElement>('radio', { name: 'claim' }).checked).toBe(true);
    fireEvent.click(box('One'));
    await waitFor(() => expect(stored()).toEqual([{ span: 'One', category: 'claim' }]));
  });
});

describe('Read', () => {
  it('is prose with the selections shown', async () => {
    const { container, box, getByRole, writes } = await mount(passage('reading', 'One two, three.', 'categories="claim"'), 'reading');
    fireEvent.click(box('One'));
    fireEvent.click(box('two'));
    await waitFor(() => expect(box('two').checked).toBe(true));
    fireEvent.click(getByRole('radio', { name: 'Read' }));
    await waitFor(() => expect(container.querySelector('input[type="checkbox"]')).toBeNull());
    expect(container.querySelector('p mark')!.textContent).toBe('One two');
    expect(container.querySelector('mark + .lo-text-selection__tag')!.textContent).toBe('claim');
    clickWithMouse(container.querySelector('mark')!);
    expect(writes().at(-1)).toEqual(['mode', 'read']);
    fireEvent.click(getByRole('radio', { name: 'Mark' }));
    await waitFor(() => expect(box('two').checked).toBe(true));
  });

  it('is all there is when read-only', async () => {
    const olx = `<Vertical id="ro_page">${passage('ro', 'One two.')}<Use ref="ro" readonly="true"/></Vertical>`;
    const { container, box, writes } = await mount(olx, 'ro');
    fireEvent.click(box('two'));
    await waitFor(() => expect(container.querySelector('mark')?.textContent).toBe('two'));
    const readonly = container.querySelectorAll('.lo-text-selection')[1];
    expect(readonly.querySelectorAll('input, button, a, [tabindex]')).toHaveLength(0);
    clickWithMouse(readonly.querySelector('mark')!);
    await settle();
    expect(writes()).toEqual([['selections', [{ span: 'two' }]]]);
  });
});

it('leaves direction to each block, in right-to-left text too', async () => {
  const { container, choice, stored } = await mount(
    passage('rtl', '# פועל\nהילדה קוראת book אחד.\n\n- אחת'), 'rtl');
  expect(container.querySelector('[role="group"]')!.innerHTML.match(/<(h3|p|ul|ol)[^>]*>/g))
    .toEqual(['<h3 dir="auto">', '<p dir="auto">', '<ul dir="auto">']);
  pointer.down(choice('book'));
  pointer.move(choice('book'), choice('הילדה'));
  pointer.up(choice('book'));
  await waitFor(() => expect(stored()).toEqual([{ span: 'הילדה book' }]));
});

it('renders only the choices that change, among 700', async () => {
  const words = Array.from({ length: 700 }, (_, i) => `word${i}`);
  const renders = vi.spyOn(Choice as unknown as { type: (props: unknown) => unknown }, 'type');
  const { choice, checked } = await mount(passage('long', words.join(' ')), 'long');
  const during = async (action: () => void) => {
    await settle();
    renders.mockClear();
    action();
    await settle();
    return renders.mock.calls.length;
  };
  expect(renders.mock.calls.length).toBeGreaterThanOrEqual(700);
  const counts = {
    press: await during(() => pointer.down(choice('word10'))),
    move: await during(() => pointer.move(choice('word10'), choice('word11'))),
    jump: await during(() => pointer.move(choice('word10'), choice('word20'))),
    release: await during(() => pointer.up(choice('word10'))),
    toggle: await during(() => clickWithMouse(choice('word300'))),
  };
  expect(checked()).toHaveLength(12);
  expect(counts).toEqual({ press: 1, move: 1, jump: 9, release: 0, toggle: 1 });
});
