// packages/shared/components/blocks/language-arts/TextSelection/grading.test.ts
import { describe, expect, it } from 'vitest';
import { gradeSelection, selectionStats } from './grading';
import { parseTextSelection } from './model';
import type { SelectionUnit, TextSelectionModel } from './types';

function modelOf(body: string, unit: SelectionUnit = 'word'): TextSelectionModel {
  const { model, diagnostics } = parseTextSelection(`Prompt\n---\n${body}`, { unit });
  expect(diagnostics).toEqual([]);
  return model!;
}

/** Token indices of the given words, each at its first occurrence. */
const pick = (model: TextSelectionModel, words: string) => words.split(' ').filter(Boolean)
  .map(word => model.tokens.findIndex(t => model.text.slice(t.start, t.end) === word));

describe('word selections', () => {
  const model = modelOf([
    '{The} [old dog|who] slept while a <<cat|cat>> ran past the [barn|where].',
    '---',
    'all: Both.',
    'found=1, errors=0: One so far.',
    'incorrect>1: Too many.',
    ': Look again.',
    '---',
    'who & where: A noun phrase.',
    'cat: Not the cat.',
  ].join('\n'));

  it.each([
    // selection, found, errors, correct, score, message
    ['old dog barn', 2, 0, 'correct', 1, 'Both. A noun phrase.'],
    ['The old dog barn', 2, 0, 'correct', 1, 'Both. A noun phrase.'],
    ['old dog', 1, 0, 'partiallyCorrect', 0.5, 'One so far. A noun phrase.'],
    ['old', 0, 0, 'incorrect', 0, 'Look again. A noun phrase.'],
    ['The', 0, 0, 'incorrect', 0, 'Look again.'],
    ['old dog barn slept while', 2, 1, 'partiallyCorrect', 0.5, 'Look again. A noun phrase.'],
    ['old dog barn slept a', 2, 2, 'incorrect', 0, 'Too many. A noun phrase.'],
    ['old dog barn cat', 2, 1, 'partiallyCorrect', 0.5, 'Look again. A noun phrase. Not the cat.'],
    // A decoy between two wrong words is its own error and splits their run.
    ['a cat ran', 0, 3, 'incorrect', 0, 'Too many. Not the cat.'],
  ])('%s', (words, found, errors, correct, score, message) => {
    const selection = pick(model, words);
    expect(selectionStats(model, selection)).toMatchObject({ total: 2, found, errors });
    expect(gradeSelection(model, selection)).toEqual({ correct, score, message });
  });

  it('is unsubmitted when nothing is selected, or only indices from other content', () => {
    expect(gradeSelection(model, [])).toEqual({ correct: 'unsubmitted', message: '' });
    expect(gradeSelection(model, [999])).toEqual({ correct: 'unsubmitted', message: '' });
  });
});

it('counts adjacent wrong sentences as one error', () => {
  const model = modelOf('[One is right.] § Two is not. § Three is not. § [Four is right.]', 'sentence');
  const everything = model.tokens.map((_, i) => i);
  expect(selectionStats(model, everything)).toMatchObject({ total: 2, found: 2, errors: 1 });
});

it('does not grade a passage without required segments, but still gives feedback', () => {
  const model = modelOf('Pick any word.\n---\nfound=0: Noted.');
  expect(gradeSelection(model, [1])).toEqual({ correct: 'unsubmitted', message: 'Noted.' });
});
