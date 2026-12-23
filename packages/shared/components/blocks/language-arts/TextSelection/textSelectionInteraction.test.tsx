// @vitest-environment jsdom
// packages/shared/components/blocks/language-arts/TextSelection/textSelectionInteraction.test.tsx
//
// Selecting: which events each action writes, in which order.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor, within } from '@testing-library/react';
import { BLOCK_REGISTRY } from '@/components/blockRegistry';
import { preloadBlockComponents } from '@/lib/blocks/loader/componentLoader';
import { correctness } from '@/lib/grading/correctness';
import { fingerprintOf } from './authoring';
import { ChoiceControl } from './_ChoiceControl';
import { SelectionList } from './_Controls';
import { clickWithMouse, installPointer, mount, inputOlx, pointer } from './testMount';

beforeAll(async () => {
  installPointer();
  await preloadBlockComponents(Object.values(BLOCK_REGISTRY));
}, 60_000);
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

/** What a browser does between two events, however close. */
const nextTask = () => act(() => new Promise(resolve => { setTimeout(resolve); }));
const settle = () => act(() => new Promise(resolve => { setTimeout(resolve, 20); }));

describe('checkbox', () => {
  // Space on a focused checkbox reaches the page as a click on it.
  it('toggles with one write, and no gesture', async () => {
    const { box, stored, writes } = await mount(inputOlx('space', 'One two three.'), 'space');
    fireEvent.click(box('two'));
    await waitFor(() => expect(box('two').checked).toBe(true));
    fireEvent.click(box('two'));
    await waitFor(() => expect(stored()).toEqual([]));
    expect(writes()).toEqual([['selections', [{ span: 'two' }]], ['selections', []]]);
  });

  it('toggles by its label, as with a tap', async () => {
    const { choice, stored, writes } = await mount(inputOlx('tap', 'One two.'), 'tap');
    pointer.down(choice('two'), { pointerType: 'touch' });
    fireEvent.click(choice('two').querySelector('span')!);
    await waitFor(() => expect(stored()).toEqual([{ span: 'two' }]));
    expect(writes()).toHaveLength(1);
  });

  it('starts each change from the one before', async () => {
    const { box, stored, writes } = await mount(inputOlx('quick', 'One two three four.'), 'quick');
    for (const word of ['One', 'two', 'two', 'three', 'four']) {
      fireEvent.click(box(word));
      await nextTask();
    }
    expect(stored()).toEqual([{ span: 'One' }, { span: 'three four' }]);
    expect(writes()).toHaveLength(5);
  });

  it('changes what is displayed, also when that came from another tab', async () => {
    const { box, checked, stored, writeElsewhere } = await mount(inputOlx('tabs', 'One two three.'), 'tabs');
    fireEvent.click(box('One'));
    act(() => writeElsewhere('selections', [{ span: 'three' }]));
    await nextTask();
    expect(checked()).toEqual(['three']);
    fireEvent.click(box('One'));
    await nextTask();
    expect(checked()).toEqual(['One', 'three']);
    expect(stored()).toEqual([{ span: 'One' }, { span: 'three' }]);
  });

  it('is a tab stop for every choice, with a way past them', async () => {
    const { container, getByText } = await mount(inputOlx('stops', 'One two.'), 'stops');
    const boxes = Array.from(container.querySelectorAll('input[type="checkbox"]'));
    expect(boxes.map(box => (box as HTMLElement).tabIndex)).toEqual([0, 0]);
    fireEvent.click(getByText('Skip the passage'));
    expect(boxes[1].compareDocumentPosition(document.activeElement!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });
});

describe('mouse', () => {
  it('click: anchor, selections, anchor; toggled once', async () => {
    const { choice, checked, writes } = await mount(inputOlx('click', 'One two.'), 'click');
    clickWithMouse(choice('two').querySelector('span')!);
    await settle();
    expect(checked()).toEqual(['two']);
    clickWithMouse(choice('two').querySelector('input')!);
    await waitFor(() => expect(checked()).toEqual([]));
    await settle();
    expect(writes()).toEqual([
      ['gestureAnchor', 'two'], ['selections', [{ span: 'two' }]], ['gestureAnchor', null],
      ['gestureAnchor', 'two'], ['selections', []], ['gestureAnchor', null],
    ]);
  });

  it('drag: previews, writes once on release, also outside', async () => {
    const { container, choice, checked, writes } = await mount(inputOlx('drag', 'One two three four.'), 'drag');
    pointer.down(choice('three'));
    pointer.move(choice('One'));
    pointer.move(choice('two'));
    expect(checked()).toEqual(['two', 'three']);
    expect(container.querySelectorAll('[data-preview="select"]')).toHaveLength(3);
    pointer.move(document.body);
    expect(checked()).toEqual(['two', 'three']);
    expect(writes()).toEqual([['gestureAnchor', 'three']]);
    pointer.up();
    await settle();
    expect(checked()).toEqual(['two', 'three']);
    expect(container.querySelector('[data-preview]')).toBeNull();
    expect(writes().slice(1)).toEqual([['selections', [{ span: 'two three' }]], ['gestureAnchor', null]]);
  });

  it('drag from a selected choice clears', async () => {
    const { container, choice, stored, writes } = await mount(inputOlx('clear', 'One two three.'), 'clear');
    pointer.down(choice('One'));
    pointer.move(choice('three'));
    pointer.up();
    await waitFor(() => expect(stored()).toEqual([{ span: 'One three' }]));
    pointer.down(choice('two'));
    pointer.move(choice('three'));
    expect(Array.from(container.querySelectorAll('[data-preview="clear"]')).map(e => e.textContent)).toEqual([' ', 'two', ' ', 'three']);
    pointer.up();
    await waitFor(() => expect(stored()).toEqual([{ span: 'One' }]));
    expect(writes()).toHaveLength(6);
  });

  it('drag within one choice toggles it, where the label drops the click', async () => {
    const { choice, checked } = await mount(inputOlx('within', 'One two.'), 'within');
    // Firefox: a label does nothing with a click if the mouse has moved.
    const dropClick = (event: Event) => {
      if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
    };
    window.addEventListener('click', dropClick);
    try {
      for (const expected of [['two'], []]) {
        clickWithMouse(choice('two').querySelector('span')!);
        await settle();
        expect(checked()).toEqual(expected);
      }
    } finally {
      window.removeEventListener('click', dropClick);
    }
  });

  it('no drag and drop during a gesture', async () => {
    const { choice } = await mount(inputOlx('dnd', 'One two.'), 'dnd');
    // fireEvent returns false for an event whose default was prevented.
    expect(fireEvent.dragStart(choice('One'))).toBe(true);
    pointer.down(choice('One'));
    expect(fireEvent.dragStart(choice('One'))).toBe(false);
    pointer.up();
    await settle();
  });

  it('release without a change writes only the anchor', async () => {
    const { choice, checked, writes, writeElsewhere } = await mount(inputOlx('same', 'One two.'), 'same');
    pointer.down(choice('One'));
    pointer.move(choice('two'));
    // The same selection arrives from another tab.
    act(() => writeElsewhere('selections', [{ span: 'One two' }]));
    await settle();
    pointer.up();
    await settle();
    expect(checked()).toEqual(['One', 'two']);
    expect(writes()).toEqual([['gestureAnchor', 'One'], ['gestureAnchor', null]]);
  });

  it.each([
    ['back to where it began: a click', ['three', 'One'], [{ span: 'One' }]],
    ['off the choice', [null], [{ span: 'One' }]],
    ['moves that are not rendered in between', ['two', 'three', null], [{ span: 'One three' }]],
  ])('drag %s', async (name, path, expected) => {
    const { choice, stored, writes } = await mount(inputOlx(name.slice(0, 3), 'One two three.'), name.slice(0, 3));
    pointer.down(choice('One'));
    act(() => { for (const word of path) pointer.move(word ? choice(word) : document.body); });
    pointer.up();
    await settle();
    expect(stored()).toEqual(expected);
    expect(writes()).toEqual([['gestureAnchor', 'One'], ['selections', expected], ['gestureAnchor', null]]);
  });

  // The order of the writes of a click comes from the events, not from their timing.
  describe('click, whatever the timing', () => {
    const CLICK_ONE = [['gestureAnchor', 'One'], ['selections', [{ span: 'One' }]], ['gestureAnchor', null]];
    const CLICK_TWO = [['gestureAnchor', 'two'], ['selections', [{ span: 'One two' }]], ['gestureAnchor', null]];

    it('late: the anchor is cleared after the write of the click', async () => {
      const { choice, writes } = await mount(inputOlx('late', 'One two.'), 'late');
      pointer.down(choice('One'));
      const clicked = pointer.release()!;
      await settle();
      expect(writes()).toEqual(CLICK_ONE.slice(0, 1));
      fireEvent.click(clicked);
      expect(writes()).toEqual(CLICK_ONE);
    });

    it('at once: all three writes are in the click', async () => {
      const { choice, writes } = await mount(inputOlx('once', 'One two.'), 'once');
      clickWithMouse(choice('One'));
      expect(writes()).toEqual(CLICK_ONE);
    });

    it('twice: each gesture ends before the next begins', async () => {
      const { choice, writes } = await mount(inputOlx('double', 'One two.'), 'double');
      clickWithMouse(choice('One'));
      await nextTask();
      clickWithMouse(choice('two'));
      expect(writes()).toEqual([...CLICK_ONE, ...CLICK_TWO]);
      await settle();
      pointer.move(choice('One'));
      expect(writes()).toHaveLength(6);
    });

    it.each([
      ['moved', 'the pointer moves', () => pointer.move(document.body, { buttons: 0 })],
      ['key', 'a key is pressed', () => fireEvent.keyDown(document.body, { key: 'Tab' })],
    ])('never: the anchor is cleared when %2$s', async (id, name, next) => {
      const { choice, writes } = await mount(inputOlx(id, 'One two.'), id);
      pointer.down(choice('One'));
      pointer.release();
      await settle();
      next();
      expect(writes()).toEqual([['gestureAnchor', 'One'], ['gestureAnchor', null]]);
    });

    it('never, and the next press comes first: the old anchor is cleared, the new one is not', async () => {
      const { choice, writes } = await mount(inputOlx('next', 'One two.'), 'next');
      pointer.down(choice('One'));
      pointer.release();
      pointer.down(choice('two'));
      const begun = [['gestureAnchor', 'One'], ['gestureAnchor', null], ['gestureAnchor', 'two']];
      expect(writes()).toEqual(begun);
      await settle();
      expect(writes()).toEqual(begun);
      pointer.up();
      expect(writes()).toEqual([...begun, ['selections', [{ span: 'two' }]], ['gestureAnchor', null]]);
    });
  });

  it.each([
    ['pointercancel', () => pointer.cancel()],
    ['a move without a button', () => pointer.move(document.body, { buttons: 0 })],
  ])('%s undoes the preview, and the next click counts', async (name, cancel) => {
    const { choice, box, checked, writes } = await mount(inputOlx(name.slice(0, 1), 'One two.'), name.slice(0, 1));
    pointer.down(choice('One'));
    pointer.move(choice('two'));
    cancel();
    await settle();
    expect(checked()).toEqual([]);
    expect(writes()).toEqual([['gestureAnchor', 'One'], ['gestureAnchor', null]]);
    // As a screen reader does: a click and nothing else.
    fireEvent.click(box('two'));
    await settle();
    expect(checked()).toEqual(['two']);
  });

  it('leaves alone a click that follows a drag at once', async () => {
    const { choice, box, checked } = await mount(inputOlx('after', 'One two three.'), 'after');
    pointer.down(choice('One'));
    pointer.move(choice('two'));
    pointer.up();
    await nextTask();
    fireEvent.click(box('three'));
    await nextTask();
    expect(checked()).toEqual(['One', 'two', 'three']);
  });

  it.each([
    ['on another choice than the last move', ['two'], 'three', 'One three'],
    ['with no move before it', [], 'two', 'One two'],
    ['back on a choice nearer than the last move', ['three'], 'two', 'One two'],
  ])('release %s ends the range there', async (name, path, end, span) => {
    const id = `end${span.length}${path.length}`;
    const { choice, stored, writes } = await mount(inputOlx(id, 'One two three.'), id);
    pointer.down(choice('One'));
    for (const word of path) pointer.move(choice(word));
    pointer.up(choice(end));
    await settle();
    expect(stored()).toEqual([{ span }]);
    expect(writes()).toEqual([['gestureAnchor', 'One'], ['selections', [{ span }]], ['gestureAnchor', null]]);
  });

  it('a press during a gesture starts no other', async () => {
    const { choice, stored, writes } = await mount(inputOlx('second', 'One two three four.'), 'second');
    pointer.down(choice('One'));
    for (const other of [{ pointerId: 2, pointerType: 'pen' }, { pointerId: 3 }]) {
      pointer.down(choice('four'), other);
      pointer.cancel(other);
    }
    pointer.move(choice('two'));
    pointer.up();
    await settle();
    expect(stored()).toEqual([{ span: 'One two' }]);
    expect(writes()).toEqual([['gestureAnchor', 'One'], ['selections', [{ span: 'One two' }]], ['gestureAnchor', null]]);
  });

  it('ignores the other buttons', async () => {
    const { choice, writes } = await mount(inputOlx('right', 'One two.'), 'right');
    pointer.down(choice('One'), { button: 2 });
    pointer.up();
    expect(writes()).toEqual([]);
  });

  it('covers no inert text between bracketed choices', async () => {
    const { choice, stored } = await mount(inputOlx('inert', 'I [went] to the ~~right~~ {home}.', 'pick="bracketed"'), 'inert');
    pointer.down(choice('home'));
    pointer.move(choice('went'));
    pointer.up();
    await waitFor(() => expect(stored()).toEqual([{ span: 'went' }, { span: 'right' }, { span: 'home' }]));
  });
});

// Both are captured by what they press, and their click goes there.
describe.each(['pen', 'touch'])('%s', pointerType => {
  it('taps, and does not drag', async () => {
    const { choice, stored, writes } = await mount(inputOlx(pointerType, 'One two three.'), pointerType);
    pointer.down(choice('One'), { pointerId: 5, pointerType });
    pointer.up(choice('One'), { pointerId: 5 });
    await settle();
    expect(stored()).toEqual([{ span: 'One' }]);
    pointer.down(choice('two'), { pointerId: 5, pointerType });
    pointer.move(choice('three'), { pointerId: 5 });
    pointer.up(choice('three'), { pointerId: 5 });
    await settle();
    expect(writes()).toEqual([['selections', [{ span: 'One' }]], ['selections', [{ span: 'One two' }]]]);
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
    pointer.move(choice('two'));
    pointer.up();
    await settle();
    expect(checked()).toEqual([]);
    expect(writes()).toEqual([['gestureAnchor', 'two'], ['gestureAnchor', null]]);
  });

  it('but not when equal content is built again', async () => {
    // Many other target passages are built during the gesture; equal text is the same passage.
    const others = Array.from({ length: 25 }, (_, i) => `other${i}`);
    const { container, choice, stored, writes, writeElsewhere } = await mount(
      `<Vertical id="equal_all">${essay('equal')}${others.map(essay).join('')}</Vertical>`, 'equal');
    fireEvent.change(container.querySelector('textarea')!, { target: { value: 'One two.' } });
    await waitFor(() => expect(choice('two')).toBeTruthy());
    pointer.down(choice('One'));
    act(() => { for (const id of others) writeElsewhere('value', `Text of ${id}.`, `${id}_essay`); });
    await waitFor(() => expect(choice(others.at(-1)!)).toBeTruthy());
    pointer.move(choice('two'));
    await settle();
    pointer.up();
    await waitFor(() => expect(writes().at(-1)).toEqual(['gestureAnchor', null]));
    expect(stored()).toEqual([{ span: 'One two' }]);
    expect(writes()).toEqual([
      ['gestureAnchor', 'One'],
      ['selections', [{ span: 'One two' }]],
      ['targetTextFingerprint', fingerprintOf('One two.')],
      ['gestureAnchor', null],
    ]);
  });

  it('when the block is unmounted', async () => {
    const { choice, unmount, writes } = await mount(inputOlx('gone', 'One two.'), 'gone');
    pointer.down(choice('One'));
    pointer.move(choice('two'));
    unmount();
    await settle();
    pointer.up(document.body);
    expect(writes()).toEqual([['gestureAnchor', 'One'], ['gestureAnchor', null]]);
  });

  it('when the Mark view is left', async () => {
    const { choice, writes, writeElsewhere } = await mount(inputOlx('ending', 'One two.'), 'ending');
    const word = choice('One');
    pointer.down(word);
    act(() => writeElsewhere('view', 'read'));
    await waitFor(() => expect(choice('One')).toBeUndefined());
    expect(writes()).toEqual([['gestureAnchor', 'One'], ['gestureAnchor', null]]);
  });

  it('when an answer being graded locks it, and then writes nothing', async () => {
    const olx = `<CapaProblem id="lock_problem"><TextSelectionGrader id="lock_grader">
      ${inputOlx('lock', '[One] two three.')}</TextSelectionGrader></CapaProblem>`;
    const { container, choice, writes, writeElsewhere } = await mount(olx, 'lock');
    pointer.down(choice('One'));
    pointer.move(choice('two'));
    act(() => writeElsewhere('pendingGrade', { submittedAt: Date.now() }, 'lock_grader'));
    act(() => writeElsewhere('correct', correctness.submitted, 'lock_grader'));
    await waitFor(() => expect(container.querySelector('input[type="checkbox"]')).toBeNull());
    pointer.move(container.querySelector('[role="group"] p')!);
    pointer.up();
    await settle();
    expect(writes()).toEqual([['gestureAnchor', 'One'], ['gestureAnchor', null]]);
  });
});

it('takes no notice of an anchor left in the store', async () => {
  const { choice, checked, stored, writeElsewhere, writes } = await mount(inputOlx('stale', 'One two three.'), 'stale');
  act(() => writeElsewhere('gestureAnchor', 'One'));
  await settle();
  pointer.move(choice('three'));
  pointer.up();
  expect(checked()).toEqual([]);
  expect(writes()).toEqual([]);
  clickWithMouse(choice('three'));
  await waitFor(() => expect(stored()).toEqual([{ span: 'three' }]));
});

describe('links', () => {
  const links = (root: Element) => Array.from(root.querySelectorAll('[role="group"] a'))
    .map(link => [link.getAttribute('aria-label') ?? link.textContent, link.getAttribute('href')]);
  const read = async ({ container, getByRole }: Awaited<ReturnType<typeof mount>>) => {
    fireEvent.click(getByRole('radio', { name: 'Read' }));
    await waitFor(() => expect(container.querySelector('input[type="checkbox"]')).toBeNull());
  };

  it('are text to select, with one anchor after it to open them', async () => {
    const mounted = await mount(inputOlx('words', 'See [the “old” guide](guide.html) now.'), 'words');
    const { container, choice, box, stored, checked } = mounted;
    expect(links(container)).toEqual([['Open link: the “old” guide', 'guide.html']]);
    const link = container.querySelector('[role="group"] a')!;
    expect(link.closest('label')).toBeNull();
    expect(link.previousElementSibling).toBe(choice('guide'));
    expect(box('old').labels![0].textContent).toBe('old');
    clickWithMouse(choice('old'));
    await waitFor(() => expect(checked()).toEqual(['old']));
    link.addEventListener('click', event => event.preventDefault());
    clickWithMouse(link);
    await settle();
    expect(stored()).toEqual([{ span: 'old' }]);
  });

  it('are after a longer choice that contains them, whose text toggles it', async () => {
    const { container, choice, stored } = await mount(
      inputOlx('within', 'See [the guide](guide.html) now. § Then go.', 'pick="between-cuts"'), 'within');
    expect(container.querySelector('[role="group"] a')!.previousElementSibling).toBe(choice('See the guide now.'));
    clickWithMouse(choice('See the guide now.').querySelector('.lo-text-selection__linked')!);
    await waitFor(() => expect(stored()).toEqual([{ span: 'See now' }]));
  });

  it('are whole in Read, whatever is selected', async () => {
    const mounted = await mount(inputOlx('whole', 'See [the *old* guide](guide.html) now.', 'categories="claim"'), 'whole');
    const { container, choice, stored } = mounted;
    pointer.down(choice('old'));
    pointer.move(choice('guide'));
    pointer.up();
    await waitFor(() => expect(stored()).toHaveLength(1));
    await read(mounted);
    expect(links(container)).toEqual([['the old guide', 'guide.html']]);
    const link = container.querySelector('[role="group"] a')!;
    expect(Array.from(link.querySelectorAll('mark')).map(mark => mark.textContent).join('')).toBe('old guide');
    expect(link.nextElementSibling!.textContent).toBe('claim');
  });

  it('can be a symbol or an image', async () => {
    const mounted = await mount(inputOlx('symbols', 'Go [→](next.html) or [![map](map.png)](map.html).'), 'symbols');
    expect(links(mounted.container)).toEqual([['Open link: →', 'next.html'], ['Open link: map.html', 'map.html']]);
    await read(mounted);
    expect(links(mounted.container)).toEqual([['→', 'next.html'], ['', 'map.html']]);
    expect(mounted.getByRole('link', { name: 'map' })).toBeTruthy();
  });

  it('are text if they could run a script', async () => {
    const mounted = await mount(inputOlx('unsafe', 'Or [this](JavaScript:alert).'), 'unsafe');
    expect(links(mounted.container)).toEqual([]);
    expect(mounted.container.querySelector('.lo-text-selection__linked')).toBeNull();
    await read(mounted);
    expect(links(mounted.container)).toEqual([]);
  });
});

describe('categories', () => {
  const olx = (id: string) => inputOlx(id, 'One two three four.', 'categories="claim, evidence"');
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
    pointer.move(choice('three'));
    pointer.up();
    await waitFor(() => expect(stored()).toEqual([{ span: 'One three', category: 'evidence' }]));
    expect(described(box('two'))).toEqual(['evidence']);
    expect(writes().filter(([field]) => field === 'activeCategory')).toEqual([['activeCategory', 'evidence']]);
  });

  it('can be changed, and selections removed, in the list', async () => {
    const { box, getByRole, stored } = await mount(olx('list'), 'list');
    fireEvent.click(box('One'));
    await nextTask();
    fireEvent.click(box('two'));
    await nextTask();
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

  it('apply to a selection made straight after the choice', async () => {
    const { box, getByRole, stored } = await mount(olx('straight'), 'straight');
    fireEvent.click(getByRole('radio', { name: 'evidence' }));
    await nextTask();
    fireEvent.click(box('One'));
    await nextTask();
    expect(stored()).toEqual([{ span: 'One', category: 'evidence' }]);
  });

  it('keep the focus on the same text when they are changed', async () => {
    const { getByRole, stored, writeElsewhere } = await mount(olx('focus'), 'focus');
    act(() => writeElsewhere('selections', [
      { span: 'One', category: 'claim' }, { span: 'two', category: 'evidence' }, { span: 'four', category: 'claim' }]));
    await nextTask();
    const control = (text: string) => getByRole<HTMLSelectElement>('combobox', { name: `Category of “${text}”` });
    control('two').focus();
    fireEvent.change(control('two'), { target: { value: 'claim' } });
    await nextTask();
    expect(stored()).toEqual([{ span: 'One two', category: 'claim' }, { span: 'four', category: 'claim' }]);
    expect(document.activeElement).toBe(control('One two'));
    fireEvent.change(control('One two'), { target: { value: 'evidence' } });
    await nextTask();
    expect(document.activeElement).toBe(control('One two'));
  });

  it('keep the focus also if something else renders before the change arrives', () => {
    const list = (rows: [number, number, string, string][]) => (
      <SelectionList
        items={rows.map(([from, to, text, category]) => ({ from, to, start: from, end: to, text, category }))}
        categories={['claim', 'evidence']}
        t={(key, values) => `${key} ${values?.text}`}
        onChange={() => {}}
      />
    );
    const before = () => list([[0, 0, 'One', 'claim'], [1, 1, 'two', 'evidence']]);
    const { getByRole, getAllByRole, rerender } = render(before());
    getAllByRole('combobox')[1].focus();
    fireEvent.change(getAllByRole('combobox')[1], { target: { value: 'claim' } });
    rerender(before());
    rerender(list([[0, 1, 'One two', 'claim']]));
    expect(document.activeElement).toBe(getByRole('combobox'));
    // Only once: a later change leaves the focus where it is.
    getByRole('button').focus();
    rerender(before());
    expect(document.activeElement).not.toBe(getAllByRole('combobox')[0]);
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
    const { container, box, getByRole, writes } = await mount(inputOlx('reading', 'One two, three.', 'categories="claim"'), 'reading');
    fireEvent.click(box('One'));
    await nextTask();
    fireEvent.click(box('two'));
    await waitFor(() => expect(box('two').checked).toBe(true));
    fireEvent.click(getByRole('radio', { name: 'Read' }));
    await waitFor(() => expect(container.querySelector('input[type="checkbox"]')).toBeNull());
    expect(container.querySelector('p mark')!.textContent).toBe('One two');
    expect(container.querySelector('mark + .lo-text-selection__category')!.textContent).toBe('claim');
    // Not a space, which would be copied.
    expect(container.querySelector('mark')!.parentElement!.textContent).toBe('One twoclaim, three.');
    clickWithMouse(container.querySelector('mark')!);
    expect(writes().at(-1)).toEqual(['view', 'read']);
    fireEvent.click(getByRole('radio', { name: 'Mark' }));
    await waitFor(() => expect(box('two').checked).toBe(true));
  });

  it('is all there is when read-only', async () => {
    const olx = `<Vertical id="ro_page">${inputOlx('ro', 'One two.')}<Use ref="ro" readonly="true"/></Vertical>`;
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
    inputOlx('rtl', '# פועל\nהילדה קוראת book אחד.\n\n- אחת'), 'rtl');
  expect(container.querySelector('[role="group"]')!.innerHTML.match(/<(h3|p|ul|ol)[^>]*>/g))
    .toEqual(['<h3 dir="auto">', '<p dir="auto">', '<ul dir="auto">']);
  pointer.down(choice('book'));
  pointer.move(choice('הילדה'));
  pointer.up();
  await waitFor(() => expect(stored()).toEqual([{ span: 'הילדה book' }]));
});

it('renders the choices that change, not the passage of 700', async () => {
  const words = Array.from({ length: 700 }, (_, i) => `word${i}`);
  const renders = vi.spyOn(ChoiceControl as unknown as { type: (props: unknown) => unknown }, 'type');
  const { choice, checked } = await mount(inputOlx('long', words.join(' ')), 'long');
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
    move: await during(() => pointer.move(choice('word11'))),
    jump: await during(() => pointer.move(choice('word20'))),
    release: await during(() => pointer.up()),
    toggle: await during(() => clickWithMouse(choice('word300'))),
  };
  expect(checked()).toHaveLength(12);
  // Protects: a change renders the choices it touches, a few times each, and never the passage.
  const touched = { press: 1, move: 1, jump: 9, release: 11, toggle: 1 };
  const RENDERS_EACH = 5;
  for (const [step, choices] of Object.entries(touched)) {
    expect(counts[step as keyof typeof counts], step).toBeLessThanOrEqual(RENDERS_EACH * choices);
  }
});
