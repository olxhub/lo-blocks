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
import { answerOn, mount, inputOlx, SOURCE_NAME as NAME } from './testMount';
import { at } from './testPassages';

beforeAll(async () => {
  await preloadBlockComponents(Object.values(BLOCK_REGISTRY));
}, 60_000);
afterEach(() => { cleanup(); });

describe('structure', () => {
  it('renders the document tree, with each selectable span one checkbox', async () => {
    const { container, getByRole } = await mount(inputOlx('doc', [
      '# Tides', 'The *sea rises. § It* falls![moon](moon.png).', '- Spring', '  1. Neap', '> Quoted'].join('\n'),
    'pick="between-cuts"'), 'doc');

    expect(getByRole('group', { name: 'Pick some.' })).toBeTruthy();
    expect(getByRole('heading', { level: 3 }).textContent).toBe('Tides');
    // Emphasis crossing a cut is split; the SelectableSpans are not.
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
    const { container, box, spans, checked, getByRole } = await mount(olx, 'clicks');

    fireEvent.click(box('dog'));
    await waitFor(() => expect(spans()).toEqual([at('#dog')]));
    fireEvent.click(box('The'));
    await waitFor(() => expect(spans()).toEqual([at('#The'), at('#dog')]));
    await waitFor(() => expect(container.textContent).toContain('Chosen: The / dog.'));
    fireEvent.click(box('asleep'));
    await waitFor(() => expect(container.textContent).toContain('Chosen: The / dog, asleep.'));
    expect(checked()).toEqual(['The', 'dog', 'asleep']);
    expect(getByRole('status').textContent).toBe('Selected: 3');
    fireEvent.click(box('The'));
    await waitFor(() => expect(spans()).toEqual([at('#dog', '#asleep')]));
  });

  it('writes one full value per change, and replays', async () => {
    const { box, stored, spans, events, key } = await mount(inputOlx('replayed', 'One two three.'), 'replayed');
    for (const [word, span] of [
      ['One', at('#One')], ['three', at('#three')], ['two', at('#One', '#three')], ['One', at('#two', '#three')],
    ] as const) {
      fireEvent.click(box(word));
      await waitFor(() => expect(spans().at(-1)).toEqual(span));
    }

    const writes = events.filter(e => e.event === 'UPDATE_SELECTION');
    expect(writes.map(e => e.selection.spans)).toEqual([
      [at('#One')], [at('#One'), at('#three')], [at('#One', '#three')], [at('#two', '#three')],
    ]);
    expect((replayToEvent(writes).component as any)[key].selection).toEqual(stored());
  });
});

describe('the stored answer', () => {
  // Written out in full, fingerprint included: this is what is in the database.
  it.each([
    ['one', 'a single token', 'Learners forget new words quickly.', ['Learners'], '',
      { spans: [{ first: '#Learners', last: '#Learners' }], fingerprint: '79c605b3' }],
    ['many', 'several tokens', 'Learners forget new words quickly.', ['Learners', 'words', 'quickly'], '',
      { spans: [{ first: '#Learners', last: '#Learners' }, { first: '#words', last: '#quickly' }], fingerprint: '79c605b3' }],
    ['repeat', 'a repeated word', 'I went. § home § went', ['went'], 'pick="between-cuts"',
      { spans: [{ first: '#went.1', last: '#went.1' }], fingerprint: '3a978e9b' }],
    ['again', 'a repeated word at the end of a span', 'I went. § Then I went.', ['Then I went.'], 'pick="between-cuts"',
      { spans: [{ first: '#Then', last: '#went.1' }], fingerprint: '80720348' }],
    ['named', 'a named key span', 'I [went home|verb], then went out.', ['went', 'home'], '',
      { spans: [{ first: 'verb', last: 'verb' }], fingerprint: '72a99dbe' }],
    ['sorted', 'a category', 'Learners forget new words quickly.', ['forget'], 'categories="verb, noun"',
      { spans: [{ first: '#forget', last: '#forget', category: 'verb' }], fingerprint: '79c605b3' }],
  ])('%s: %s, one event for each change', async (id, _, body, texts, attributes, expected) => {
    const { box, checked, stored, events, key } = await mount(inputOlx(id, body, attributes), id);
    for (const [i, text] of texts.entries()) {
      fireEvent.click(box(text));
      await waitFor(() => expect(checked()).toHaveLength(i + 1));
    }
    const written = events.filter(e => e.id === key && e.field);
    expect(written.map(e => e.event)).toEqual(texts.map(() => 'UPDATE_SELECTION'));
    expect(written.at(-1).selection).toEqual(expected);
    expect(stored()).toEqual(expected);
  });
});

describe('whatever is stored', () => {
  const page = (id: string, body: string) => `<Vertical id="${id}_page">${inputOlx(id, body)}
    <Markdown>Chosen: {{@${id}.selectedSegments.join(' / ')}}; {{@${id}.selection.length}}, {{@${id}.value.length}}.</Markdown></Vertical>`;

  // The author changed the brackets, for one.
  it('is shown and shared as what the passage supports, and left in place until the learner acts', async () => {
    const { container, writes, writeElsewhere, checked, stored, box } = await mount(page('junk', 'One two three.'), 'junk');
    const junk = answerOn('One two three.', [at('#two'), at('#gone'), 7, at('#two')]);
    writeElsewhere('selection', junk);
    await waitFor(() => expect(container.textContent).toContain('Chosen: two; 1, 1.'));
    expect(checked()).toEqual(['two']);
    expect(stored()).toEqual(junk);
    expect(writes()).toEqual([]);
    fireEvent.click(box('three'));
    await waitFor(() => expect(stored()).toEqual(answerOn('One two three.', [at('#two', '#three')])));
  });

  it('keeps what still has its IDs after the author edits the passage, and writes nothing by reading', async () => {
    const BEFORE = 'Learners forget new words quickly.';
    const AFTER = 'Learners forget most words very quickly.';
    const { container, writes, writeElsewhere, checked, stored, box } = await mount(page('inserted', AFTER), 'inserted');
    // "new" is gone from the passage; "Learners" is still there.
    const old = answerOn(BEFORE, [at('#Learners'), at('#new')]);
    writeElsewhere('selection', old);
    await waitFor(() => expect(container.textContent).toContain('Chosen: Learners; 1, 1.'));
    expect(stored()).toEqual(old);
    expect(checked()).toEqual(['Learners']);
    expect(writes()).toEqual([]);
    // The next answer is written whole, on this text: the span that no longer fits is gone from storage.
    fireEvent.click(box('very'));
    await waitFor(() => expect(checked()).toEqual(['Learners', 'very']));
    expect(stored()).toEqual(answerOn(AFTER, [at('#Learners'), at('#very')]));
  });

  it.each([
    ['old', 'the format before this one', [{ span: 'two' }]],
    ['mixed', 'its spans in the new object', answerOn('One two.', [{ span: 'two' }])],
    ['bare', 'no fingerprint', { spans: [at('#two')] }],
    ['list', 'a list of spans', [at('#two')]],
    ['text', 'text', 'two'],
    ['none', 'null', null],
    ['odd', 'spans that are no list', { ...answerOn('One two.', []), spans: at('#two') }],
  ])('%s: is empty for %s', async (id, _, value) => {
    const { container, writeElsewhere, checked, stored } = await mount(page(id, 'One two.'), id);
    writeElsewhere('selection', value);
    await waitFor(() => expect(stored()).toEqual(value));
    await waitFor(() => expect(container.textContent).toContain('Chosen: ; 0, 0.'));
    expect(checked()).toEqual([]);
  });
});

describe('target=', () => {
  // Graded as well, so that the grader is seen to read what everything else reads.
  const page = (id: string) => `<Vertical id="${id}_page">
    <TextArea id="${id}_essay"/>
    <CapaProblem id="${id}_problem" grade="immediate"><TextSelectionCountGrader id="${id}_grader" min="1">
      <TextSelectionInput id="${id}" target="${id}_essay" pick="between-cuts"/>
    </TextSelectionCountGrader></CapaProblem>
    <Markdown>Chosen: {{@${id}.selectedSegments.join(' / ')}}; {{@${id}.selection.length}}, {{@${id}.value.length}}.</Markdown></Vertical>`;
  const FIRST = 'I think so. § [Yes]\nBecause.';
  const EDITED = 'I think so!\nBecause.';

  /** The page, with FIRST written in the TextArea. */
  async function mountPage(id: string) {
    const mounted = await mount(page(id), id);
    const { container, selectable } = mounted;
    const write = (value: string) => fireEvent.change(container.querySelector('textarea')!, { target: { value } });
    write(FIRST);
    await waitFor(() => expect(selectable('Because.')).toBeTruthy());
    return { ...mounted, write };
  }

  it('selects from what the learner wrote, none of it markup, with one write', async () => {
    const { container, box, selectable, stored, writes } = await mountPage('own');
    expect(selectable('I think so. § [Yes]')).toBeTruthy();
    expect(container.querySelector('[role="group"]')!.getAttribute('aria-label')).toBe('Passage');
    fireEvent.click(box('Because.'));
    await waitFor(() => expect(container.textContent).toContain('Chosen: Because.; 1, 1.'));
    await waitFor(() => expect(container.textContent).toContain('✅'));
    expect(stored()).toEqual(answerOn(FIRST, [at('#Because')]));
    expect(writes()).toHaveLength(1);
  });

  it('keeps a selection while the learner edits around it, loses it with its words, and has it back with them', async () => {
    const { container, box, selectable, checked, write, stored, writes } = await mountPage('edited');
    fireEvent.click(box('Because.'));
    await waitFor(() => expect(container.textContent).toContain('✅'));

    // "Because." is still there, with the same SpanId.
    write(EDITED);
    await waitFor(() => expect(selectable('I think so!')).toBeTruthy());
    expect(checked()).toEqual(['Because.']);
    expect(container.textContent).toContain('Chosen: Because.; 1, 1.');
    expect(container.textContent).toContain('✅');

    // Now it is not.
    write('I think so!');
    await waitFor(() => expect(container.textContent).toContain('Chosen: ; 0, 0.'));
    await waitFor(() => expect(container.textContent).not.toContain('✅'));
    expect(checked()).toEqual([]);
    expect(container.querySelector('[role="status"]')!.textContent).toBe('Selected: 0');
    // Reading wrote nothing.
    expect(stored()).toEqual(answerOn(FIRST, [at('#Because')]));
    expect(writes()).toHaveLength(1);

    write(FIRST);
    await waitFor(() => expect(container.textContent).toContain('Chosen: Because.; 1, 1.'));
    await waitFor(() => expect(container.textContent).toContain('✅'));
    expect(checked()).toEqual(['Because.']);
    expect(writes()).toHaveLength(1);

    fireEvent.click(box('I think so. § [Yes]'));
    await waitFor(() => expect(checked()).toEqual(['I think so. § [Yes]', 'Because.']));
    expect(stored()).toEqual(answerOn(FIRST, [at('#I', '#Yes'), at('#Because')]));
    expect(writes()).toHaveLength(2);
  });

  it('adds the next answer to what was kept, with the fingerprint of the new text', async () => {
    const { container, box, selectable, checked, write, stored, writes } = await mountPage('again');
    fireEvent.click(box('Because.'));
    await waitFor(() => expect(checked()).toEqual(['Because.']));
    write(EDITED);
    await waitFor(() => expect(selectable('I think so!')).toBeTruthy());
    fireEvent.click(box('I think so!'));
    await waitFor(() => expect(container.textContent).toContain('Chosen: I think so! / Because.; 2, 2.'));
    expect(checked()).toEqual(['I think so!', 'Because.']);
    expect(stored()).toEqual(answerOn(EDITED, [at('#I', '#so'), at('#Because')]));
    expect(writes()).toHaveLength(2);
  });

  it('replays: the logged events give the same fields, and so the same answer', async () => {
    const { box, checked, write, stored, events, key, reduxStore } = await mountPage('logged');
    fireEvent.click(box('Because.'));
    await waitFor(() => expect(checked()).toEqual(['Because.']));
    write('I think so!');
    await waitFor(() => expect(checked()).toEqual([]));

    const replayed = replayToEvent(events).component as any;
    const live = (reduxStore.getState() as any).application_state.component;
    expect(replayed[key]).toEqual(live[key]);
    expect(replayed[key].selection).toEqual(stored());
    // The text that the answer is read against is in the log too.
    expect(replayed[`${key}_essay`]).toEqual(live[`${key}_essay`]);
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
  const files = new InMemoryStorageProvider({
    'verbs.textSelectionpeg': 'Pick the verb.\n---\nDogs [bark].',
    'cut.textSelectionpeg': 'Pick.\n---\nOne § two.',
  });
  const load = (olx: string) => parseOLX(olx, [toMemoryRef(NAME)], files, TEST_NS);

  it('reads the passage from a file', async () => {
    const { idMap, errors } = await load('<TextSelectionInput id="file" src="verbs.textSelectionpeg"/>');
    expect(errors).toEqual([]);
    const [entry] = Object.values((idMap as any)[`${TEST_NS}/file`]) as any[];
    expect(entry.kids.parsed.passage.displayText).toBe('Dogs bark.');
  });

  it('gives a mistake its place in the file', async () => {
    const { errors } = await load('<TextSelectionInput id="cut" src="cut.textSelectionpeg"/>');
    // Protects: with src= the platform gets the mistake's own file and position, not only a line in the message.
    expect(errors).toMatchObject([{
      type: 'parse_error',
      location: { provenance: [expect.stringContaining('cut.textSelectionpeg')], line: 3, column: 5, offset: 14 },
      technical: { severity: 'warning', code: 'ignored-cut', range: { start: 14, end: 15 } },
    }]);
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
    expect(container.querySelectorAll('[data-selectable]')).toHaveLength(2);
    expect(await errorsIn(inputOlx('warned', 'One § two.'))).toContain('pick="between-cuts"');
    // Protects: inline, the block cannot know the file position, and must not claim one.
    const { errors } = await parseOLX(inputOlx('warned', 'One § two.'), [toMemoryRef(NAME)], undefined, TEST_NS);
    expect(errors).toMatchObject([{ technical: { severity: 'warning', code: 'ignored-cut' } }]);
    expect(errors[0].location).not.toHaveProperty('line');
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
