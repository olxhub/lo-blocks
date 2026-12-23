// @vitest-environment jsdom
// packages/shared/components/blocks/language-arts/TextSelection/textSelectionBlocks.test.tsx
//
// The blocks through the real parser, store and event stream. How a learner
// selects is in textSelectionInteraction.test.tsx.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, waitFor } from '@testing-library/react';
import { BLOCK_REGISTRY } from '@/components/blockRegistry';
import { preloadBlockComponents } from '@/lib/blocks/loader/componentLoader';
import { parseOLX } from '@/lib/content/parseOLX';
import { replayToEvent } from '@/lib/replay';
import { InMemoryStorageProvider } from '@/lib/storage/lofs/providers/memory';
import { TEST_NS } from '@/lib/test-utils';
import { toMemoryRef } from '@/lib/types/storage';
import { mount, inputOlx, SOURCE_NAME as NAME } from './testMount';

beforeAll(async () => {
  await preloadBlockComponents(Object.values(BLOCK_REGISTRY));
}, 60_000);
afterEach(() => { cleanup(); });

describe('structure', () => {
  it('renders the document tree, with each choice one checkbox', async () => {
    const { container, getByRole } = await mount(inputOlx('doc', [
      '# Tides', 'The *sea rises. § It* falls![moon](moon.png).', '- Spring', '  1. Neap', '> Quoted'].join('\n'),
    'pick="between-cuts"'), 'doc');

    expect(getByRole('group', { name: 'Pick some.' })).toBeTruthy();
    expect(getByRole('heading', { level: 3 }).textContent).toBe('Tides');
    // Emphasis crossing a cut is split; the choices are not.
    const [rises, falls] = Array.from(container.querySelectorAll('p label > span'));
    expect(rises.innerHTML).toBe('The <em>sea rises.</em>');
    expect(falls.innerHTML).toMatch(/^<em>It<\/em> falls<img [^>]*alt="moon"[^>]*>\.$/);
    expect(container.querySelector('ul > li > ol > li')!.textContent).toBe('Neap');
    expect(container.querySelector('blockquote')!.textContent).toBe('Quoted');
    expect(getByRole('checkbox', { name: 'The sea rises.' })).toBeTruthy();
    // No block element in a label.
    expect(container.querySelector('label :is(p, h3, li, blockquote)')).toBeNull();
  });
});

describe('selecting', () => {
  it('toggles by click, stores canonical values and derives text', async () => {
    const olx = `<Vertical id="clicks_page">${inputOlx('clicks', 'The big dog, asleep.')}
      <Markdown>Chosen: {{@clicks.selectedSegments.join(' / ')}}.</Markdown></Vertical>`;
    const { container, box, stored, checked, getByRole } = await mount(olx, 'clicks');

    fireEvent.click(box('dog'));
    await waitFor(() => expect(stored()).toEqual([{ span: 'dog' }]));
    fireEvent.click(box('The'));
    await waitFor(() => expect(stored()).toEqual([{ span: 'The' }, { span: 'dog' }]));
    await waitFor(() => expect(container.textContent).toContain('Chosen: The / dog.'));
    fireEvent.click(box('asleep'));
    await waitFor(() => expect(container.textContent).toContain('Chosen: The / dog, asleep.'));
    expect(checked()).toEqual(['The', 'dog', 'asleep']);
    expect(getByRole('status').textContent).toBe('Selected: 3');
    fireEvent.click(box('The'));
    await waitFor(() => expect(stored()).toEqual([{ span: 'dog asleep' }]));
  });

  it('writes one full value per change, and replays', async () => {
    const { box, stored, events, key } = await mount(inputOlx('replayed', 'One two three.'), 'replayed');
    for (const [word, span] of [['One', 'One'], ['three', 'three'], ['two', 'One three'], ['One', 'two three']]) {
      fireEvent.click(box(word));
      await waitFor(() => expect(stored().at(-1)).toEqual({ span }));
    }

    const writes = events.filter(e => e.event === 'UPDATE_SELECTIONS');
    expect(writes.map(e => e.selections)).toEqual([
      [{ span: 'One' }], [{ span: 'One' }, { span: 'three' }], [{ span: 'One three' }], [{ span: 'two three' }],
    ]);
    expect((replayToEvent(writes).component as any)[key].selections).toEqual(stored());
  });
});

describe('whatever is stored', () => {
  // Written by another version of the content, for one.
  it('is shown and shared as what the passage supports, and left in place until the learner acts', async () => {
    const olx = `<Vertical id="junk_page">${inputOlx('junk', 'One two three.')}
      <Markdown>Chosen: {{@junk.selectedSegments.join(' / ')}}; {{@junk.selections.length}}, {{@junk.value.length}}.</Markdown></Vertical>`;
    const { container, writes, writeElsewhere, checked, stored, box } = await mount(olx, 'junk');
    const junk = [{ span: 'two' }, { span: 'gone' }, 7, { span: 'two' }];
    writeElsewhere('selections', junk);
    await waitFor(() => expect(container.textContent).toContain('Chosen: two; 1, 1.'));
    expect(checked()).toEqual(['two']);
    expect(stored()).toEqual(junk);
    expect(writes()).toEqual([]);
    fireEvent.click(box('three'));
    await waitFor(() => expect(stored()).toEqual([{ span: 'two three' }]));
  });
});

describe('target=', () => {
  const page = (id: string, attributes = '') => `<Vertical id="${id}_page">
    <TextArea id="${id}_essay"/>
    <TextSelectionInput id="${id}" target="${id}_essay" pick="between-cuts" ${attributes}/>
    <Markdown>Chosen: {{@${id}.selectedSegments.join(' / ')}}.</Markdown></Vertical>`;

  it('selects from what the learner wrote, and follows it', async () => {
    const { container, box, choice, checked } = await mount(page('own'), 'own');
    const essay = container.querySelector('textarea')!;
    fireEvent.change(essay, { target: { value: 'I think so. § [Yes]\nBecause.' } });
    await waitFor(() => expect(choice('Because.')).toBeTruthy());
    expect(choice('I think so. § [Yes]')).toBeTruthy();
    expect(container.querySelector('[role="group"]')!.getAttribute('aria-label')).toBe('Passage');
    fireEvent.click(box('Because.'));
    await waitFor(() => expect(container.textContent).toContain('Chosen: Because..'));
    fireEvent.change(essay, { target: { value: 'New start.\nBecause.' } });
    await waitFor(() => expect(choice('New start.')).toBeTruthy());
    expect(checked()).toEqual(['Because.']);
    fireEvent.change(essay, { target: { value: 'New start.' } });
    await waitFor(() => expect(container.textContent).toContain('Chosen: .'));
  });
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
    const { container, box, checked, queryByText } = await mount(simple('live', ''), 'live_input');
    expect(queryByText(/^Check/)).toBeNull();
    fireEvent.click(box('Dogs'));
    await waitFor(() => expect(container.textContent).toContain('Look for the action.'));
    expect(container.textContent).not.toContain('❌');
    fireEvent.click(box('Dogs'));
    await waitFor(() => expect(checked()).toEqual([]));
    fireEvent.click(box('bark'));
    await waitFor(() => expect(container.textContent).toContain('Yes.'));
    expect(container.textContent).toContain('✅');
  });

  it('reveals the answer in selfcheck mode, in text and in the passage', async () => {
    const { container, getByText } = await mount(simple('self', 'mode="selfcheck" title="Verbs"'), 'self_input');
    fireEvent.click(getByText('Show Answer'));
    await waitFor(() => expect(container.querySelector('.lo-text-selection__answer')?.textContent).toContain('bark'));
    expect(container.querySelector('.lo-text-selection__answer-text')!.textContent).toBe('bark');
  });

  it('with the answer, names optional and decoy text in words, and keeps the selection', async () => {
    const { container, box, getByText } = await mount(`<SimpleTextSelection id="roles" mode="selfcheck">
Pick.
---
{The} [dog|dog] chased ~~a cat~~ home.
</SimpleTextSelection>`, 'roles_input');
    fireEvent.click(box('cat'));
    fireEvent.click(getByText('Show Answer'));
    await waitFor(() => expect(container.querySelector('.lo-text-selection__answer')).toBeTruthy());
    const all = (selector: string) => Array.from(container.querySelectorAll(selector));
    const withRole = (selector: string) =>
      all(selector).map(e => [e.textContent, e.getAttribute('data-role')]);
    expect(withRole('.lo-text-selection__answer-text'))
      .toEqual([['The', 'optional'], ['dog', 'required'], ['a ', 'decoy'], ['cat', 'decoy']]);
    expect(withRole('.lo-text-selection__passage .lo-text-selection__category'))
      .toEqual([['also fine', 'optional'], ['not this', 'decoy']]);
    expect(container.querySelector('.lo-text-selection__passage')!.textContent)
      .toBe('Thealso fine dog chased a catnot this home.');
    expect(container.querySelector('mark.lo-text-selection__selected')!.textContent).toBe('cat');
    expect(all('.lo-text-selection__answer li').map(e => e.textContent)).toEqual(['dog']);
  });

  it('names the category in the answer where one is required', async () => {
    const { container, getByText } = await mount(`<SimpleTextSelection id="named" mode="selfcheck" categories="noun, verb">
Pick.
---
[Dogs] [bark|:verb] loudly.
</SimpleTextSelection>`, 'named_input');
    fireEvent.click(getByText('Show Answer'));
    const answers = () => Array.from(container.querySelectorAll('.lo-text-selection__answer li'));
    await waitFor(() => expect(answers().map(e => e.textContent)).toEqual(['Dogs', 'bark verb']));
    expect(container.querySelector('input[type="checkbox"]')).toBeNull();
  });

  it('passes problem attributes on', async () => {
    const olx = simple('opts', 'mode="graded" title="Verbs" maxAttempts="2" showAnswer="never"');
    const { idMap } = await parseOLX(olx, [toMemoryRef(NAME)], undefined, TEST_NS);
    const entry = (id: string) => Object.values((idMap as any)[`${TEST_NS}/${id}`])[0] as any;
    expect(entry('opts_problem').attributes)
      .toEqual({ id: 'opts_problem', grade: 'submit', title: 'Verbs', maxAttempts: '2', showAnswer: 'never' });
    expect(entry('opts_grader').attributes).toMatchObject({ gradeMode: 'submit' });
  });

  it('passes input attributes on', async () => {
    const { idMap } = await parseOLX(
      simple('inputs', 'pick="bracketed" categories="verb"'), [toMemoryRef(NAME)], undefined, TEST_NS);
    const [entry] = Object.values((idMap as any)[`${TEST_NS}/inputs_input`]) as any[];
    expect(entry.attributes).toEqual({ id: 'inputs_input', pick: 'bracketed', categories: 'verb' });
  });
});

describe('graders', () => {
  const graded = (id: string, grader: string, body: string) => `<CapaProblem id="${id}" title="T" grade="immediate">
    <${grader}><TextSelectionInput id="${id}_input"><![CDATA[Pick.\n---\n${body}]]></TextSelectionInput></${grader.split(' ')[0]}></CapaProblem>`;

  it('TextSelectionGrader applies scoring and penalty', async () => {
    const olx = graded(
      'weighted',
      'TextSelectionGrader scoring="weighted" penalty="0"',
      '[One] two.\n---\nfound=1: Found it.',
    );
    const { container, box, checked } = await mount(olx, 'weighted_input');
    fireEvent.click(box('One'));
    await waitFor(() => expect(checked()).toEqual(['One']));
    fireEvent.click(box('two'));
    await waitFor(() => expect(checked()).toEqual(['One', 'two']));
    await waitFor(() => expect(container.textContent).toContain('Found it.'));
    expect(container.textContent).toContain('✅');
  });

  it('TextSelectionGrader sums up progress where no rule holds', async () => {
    const olx = graded('summed', 'TextSelectionGrader', '[One] [two] three.');
    const { container, box } = await mount(olx, 'summed_input');
    fireEvent.click(box('One'));
    await waitFor(() => expect(container.textContent).toContain('1 of 2 found'));
    fireEvent.click(box('three'));
    await waitFor(() => expect(container.textContent).toContain('1 of 2 found, 1 incorrect'));
  });

  it('TextSelectionCountGrader calls a wrong number invalid', async () => {
    const olx = graded('counted', 'TextSelectionCountGrader min="2" max="2"', 'One two three.');
    const { container, box } = await mount(olx, 'counted_input');
    fireEvent.click(box('One'));
    await waitFor(() => expect(container.textContent).toContain('Select exactly 2. You have selected 1.'));
    fireEvent.click(box('two'));
    await waitFor(() => expect(container.textContent).toContain('✅'));
  });
});

describe('src=', () => {
  const files = new InMemoryStorageProvider({ 'verbs.textSelectionpeg': 'Pick the verb.\n---\nDogs [bark].' });
  const load = (olx: string) => parseOLX(olx, [toMemoryRef(NAME)], files, TEST_NS);

  it('reads the passage from a file', async () => {
    const { idMap, errors } = await load('<TextSelectionInput id="file" src="verbs.textSelectionpeg"/>');
    expect(errors).toEqual([]);
    const [entry] = Object.values((idMap as any)[`${TEST_NS}/file`]) as any[];
    expect(entry.kids.parsed.passage.text).toBe('Dogs bark.');
  });

  it('refuses a file and inline text together', async () => {
    const { errors } = await load(
      '<TextSelectionInput id="both" src="verbs.textSelectionpeg">Pick.\n---\nCats purr.</TextSelectionInput>',
    );
    expect(errors.map(e => e.message).join()).toContain('Use only one.');
  });

  it('refuses a file or inline text together with target=', async () => {
    for (const olx of [
      '<TextSelectionInput id="both" target="essay" src="verbs.textSelectionpeg"/>',
      '<TextSelectionInput id="both" target="essay">Pick.\n---\nCats purr.</TextSelectionInput>',
    ]) expect((await load(olx)).errors.map(e => e.message).join()).toContain('Use only one.');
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
    const { container } = await mount(inputOlx('warned', 'One § two.'), 'warned');
    expect(container.querySelectorAll('[data-choice]')).toHaveLength(2);
    expect(await errorsIn(inputOlx('warned', 'One § two.'))).toContain('pick="between-cuts"');
  });

  it.each([
    ['TextSelectionInput', 'categories="claim, two words"'],
    ['TextSelectionInput', 'categories="claim, claim"'],
    ['TextSelectionInput', 'target="essay" pick="bracketed"'],
    ['TextSelectionInput', 'unit="sentence"'],
    ['TextSelectionInput', 'piece="word"'],
    ['TextSelectionGrader', 'penalty="-1"'],
    ['TextSelectionGrader', 'scoring="lenient"'],
    ['TextSelectionCountGrader', 'min="3" max="2"'],
    ['TextSelectionCountGrader', 'min="0"'],
    ['TextSelectionCountGrader', 'max="0"'],
  ])('%s refuses %s', async (tag, attributes) => {
    expect(await errorsIn(`<${tag} id="refused" ${attributes}></${tag}>`)).toContain('refused');
  });

  it('SimpleTextSelection refuses target=, and names the block to use', async () => {
    expect(await errorsIn('<SimpleTextSelection id="aimed" target="essay"/>'))
      .toContain('use <TextSelectionInput target="…">');
  });

  it('shows the error in place of the block', async () => {
    const { container } = await mount(inputOlx('broken', 'The [dog sat.'), 'broken');
    expect(container.querySelector('.lo-display-error')?.textContent).toContain('The [dog sat.');
  });
});
