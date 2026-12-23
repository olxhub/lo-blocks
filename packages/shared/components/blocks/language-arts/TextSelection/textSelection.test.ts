// packages/shared/components/blocks/language-arts/TextSelection/textSelection.test.ts
import { describe, expect, it } from 'vitest';
import { getParserForExtension, pegTemplates } from '@/generated/parserRegistry';
import { parseTextSelection } from './model';
import { canonicalizeSelection, selectedSegments, selectionToSpans, unitTokens } from './selection';
import type { Block, InlineNode, SelectionUnit, TextSelectionModel } from './types';

const parse = (passage: string, unit: SelectionUnit = 'word') =>
  parseTextSelection(`Prompt\n---\n${passage}`, { unit });

function modelOf(passage: string, unit?: SelectionUnit): TextSelectionModel {
  const { model, diagnostics } = parse(passage, unit);
  expect(diagnostics).toEqual([]);
  return model!;
}

/** [severity, code, source text] of every diagnostic. */
function problems(passage: string, unit?: SelectionUnit) {
  const source = `Prompt\n---\n${passage}`;
  const { model, diagnostics } = parse(passage, unit);
  expect(model === null).toBe(diagnostics.some(d => d.severity === 'error'));
  return diagnostics.map(d => [d.severity, d.code, source.slice(d.source.start, d.source.end)]);
}

const words = (passage: string) => {
  const { text, tokens } = modelOf(passage);
  return tokens.map(t => text.slice(t.start, t.end));
};
const unitTexts = (m: TextSelectionModel) => m.units.map(u => m.text.slice(u.display.start, u.display.end));
const spanTexts = (m: TextSelectionModel, selection: number[]) =>
  selectionToSpans(m, selection).map(({ offset, length }) => m.text.slice(offset, offset + length));
const leaves = (nodes: InlineNode[]): InlineNode[] =>
  nodes.flatMap(n => ('children' in n ? leaves(n.children) : [n]));

describe('document tree and display text', () => {
  it('recognises blocks without needing blank lines between them', () => {
    const m = modelOf('# Tides\nThe sea rises.\n- Spring\n  tide\n2) Neap\nAfter the list.\n> Quoted\n> twice\n\nEnd.');
    expect(m.blocks.map(b => b.type)).toEqual(
      ['heading', 'paragraph', 'listItem', 'listItem', 'paragraph', 'blockquote', 'paragraph']);
    expect(m.text).toBe('Tides\n\nThe sea rises.\n\nSpring\ntide\n\nNeap\n\nAfter the list.\n\nQuoted\ntwice\n\nEnd.');
    expect(m.blocks[3]).toMatchObject({ ordinal: 2 });
  });

  it('keeps line breaks, and collapses blank lines and spaces', () => {
    expect(modelOf('  One  two \nthree\n\n\n\tfour').text).toBe('One two\nthree\n\nfour');
  });

  it('treats a bullet character as a list marker, but not a year', () => {
    expect(modelOf('• Rain\n1984. It began.').blocks.map(b => b.type)).toEqual(['listItem', 'paragraph']);
  });

  it('gives every node source and display ranges', () => {
    const passage = '> The *very [old|age] dog*\n> slept, it **snored**.';
    const source = `Prompt\n---\n${passage}`;
    const m = modelOf(passage);
    const seen: Record<string, [string, string]> = {};
    const visit = (n: InlineNode | Block) => {
      seen[n.type] = [source.slice(n.source.start, n.source.end), m.text.slice(n.display.start, n.display.end)];
      if ('children' in n) n.children.forEach(visit);
    };
    m.blocks.forEach(visit);
    expect(seen).toMatchObject({
      blockquote: [passage, 'The very old dog\nslept, it snored.'],
      emphasis: ['*very [old|age] dog*', 'very old dog'],
      annotation: ['[old|age]', 'old'],
      strong: ['**snored**', 'snored'],
    });
  });

  it('tiles each block with its leaves', () => {
    for (const passage of ['a § *b* § [ c ] § ', '§ x §\n § y', 'one ![i](i.png) two', '{}one {} two', '![i](i.png)']) {
      const { blocks, text } = parse(`${passage}\n\nlast`, 'sentence').model!;
      for (const block of blocks) {
        const drawn = leaves(block.children).map(n => text.slice(n.display.start, n.display.end)).join('');
        expect(drawn).toBe(text.slice(block.display.start, block.display.end));
      }
      expect(text).not.toMatch(/ {2}| \n|\n /);
    }
  });

  it('handles escapes, nested emphasis and literal asterisks', () => {
    expect(modelOf(String.raw`\[pause\] \§ a\b \*x\* 2 * 3 snake_case_name ***both*** *in **out***`).text)
      .toBe('[pause] § a\\b *x* 2 * 3 snake_case_name both in out');
  });

  it('accepts CRLF with correct source ranges', () => {
    const source = 'P\r\n---\r\nOne\r\n[two]\r\n';
    const m = parseTextSelection(source).model!;
    expect(m.text).toBe('One\ntwo');
    expect(source.slice(m.segments[0].source.start, m.segments[0].source.end)).toBe('[two]');
  });
});

describe('links and images', () => {
  it('leave token indices as if they were plain text', () => {
    const plain = modelOf('See the full report now.');
    const linked = modelOf('See ![logo](a.png) the [full *report*](https://example.org/a_b?c=*) now.\n\n![end](b.png)');
    expect(linked.text).toBe(plain.text);
    expect(linked.tokens).toEqual(plain.tokens);
  });

  it('can be inside a segment', () => {
    const m = modelOf('Read [[this page](x.html)|page] first.');
    expect(m.segments).toMatchObject([{ role: 'required', label: 'page', tokens: [1, 2] }]);
  });

  it('are not confused with a required segment before a parenthesis', () => {
    expect(problems('[Rain](or snow) fell.')).toEqual([['error', 'bad-link', '[Rain](']]);
    expect(modelOf(String.raw`[Rain]\(or snow) fell. [Hail] (ice)`).segments).toHaveLength(2);
  });
});

describe('word tokenizer, version 1', () => {
  // Stored answers depend on this table. A changed row needs a version bump.
  it.each([
    ['“Well,” she said—quietly.', ['Well', 'she', 'said', 'quietly']],
    ["don't isn’t rock'n'roll", ["don't", 'isn’t', "rock'n'roll"]],
    ["the workers' 'own' tools", ['the', 'workers', 'own', 'tools']],
    ['a low-income, mid-19th-century town', ['a', 'low-income', 'mid-19th-century', 'town']],
    ['pages 12–19, North–South and/or', ['pages', '12–19', 'North', 'South', 'and', 'or']],
    ['48,414 at 3.5% for $20, €1.50 or 10.5kg.', ['48,414', 'at', '3.5%', 'for', '$20', '€1.50', 'or', '10.5kg']],
    ['The U.S. at 5 p.m. (e.g., J. Doe)', ['The', 'U.S.', 'at', '5', 'p.m.', 'e.g.', 'J', 'Doe']],
    ['doi:10.1234/ab-c.2020.12. See https://example.org/a/?q=1.', ['doi', '10.1234/ab-c.2020.12', 'See', 'https://example.org/a/?q=1']],
    ['Zażółć cafe\u0301 שלום مرحبا', ['Zażółć', 'cafe\u0301', 'שלום', 'مرحبا']],
    ['… • & 🙂 yes', ['yes']],
  ])('%s', (passage, expected) => expect(words(passage)).toEqual(expected));

  it('ignores markup inside a word', () => expect(words('re*cord*ing')).toEqual(['recording']));

  it('records its identity in the model', () =>
    expect(modelOf('x').tokenizer).toEqual({ name: 'word', version: 1 }));
});

describe('units', () => {
  const passage = '# Frogs\nAda:\nFrogs sing. § They “sleep.” §\n…\n\nBen: Do they?';

  it('sentence: marks, line breaks and blocks are boundaries', () => {
    const m = modelOf(passage, 'sentence');
    expect(unitTexts(m)).toEqual(['Frogs', 'Ada:', 'Frogs sing.', 'They “sleep.”', 'Ben: Do they?']);
    expect(m.text).not.toContain('§');
  });

  it('a mark at the end of a line or block is redundant', () => {
    const bare = modelOf('One.\nTwo. § Three.\n\nFour.', 'sentence');
    const marked = modelOf('One. §\nTwo. § Three. §\n\nFour. §', 'sentence');
    expect([marked.text, marked.tokens, marked.units]).toEqual([bare.text, bare.tokens, bare.units]);
  });

  it('paragraph: only blocks are boundaries', () => {
    expect(unitTexts(modelOf('# Frogs\nAda:\nFrogs sing.\n\nBen: Do they?', 'paragraph')))
      .toEqual(['Frogs', 'Ada:\nFrogs sing.', 'Ben: Do they?']);
  });

  it('word: each token is a unit', () => {
    const m = modelOf('Frogs sing, loudly.');
    expect(unitTexts(m)).toEqual(['Frogs', 'sing', 'loudly']);
  });

  it.each(['word', 'sentence', 'paragraph'] as const)('%s: every token is in exactly one unit', unit => {
    const m = parse(passage, unit).model!;
    expect(m.units.flatMap((_, u) => unitTokens(m, u))).toEqual(m.tokens.map((_, i) => i));
    m.tokens.forEach((token, i) => expect(unitTokens(m, token.unit)).toContain(i));
    expect(m.units.every(u => u.selectable)).toBe(true);
  });
});

describe('answer key', () => {
  it('maps segments to tokens', () => {
    const m = modelOf('{The} [old grey dog|subject] <<slowly>> ate.');
    expect(m.segments).toMatchObject([
      { role: 'optional', tokens: [0] },
      { role: 'required', label: 'subject', tokens: [1, 2, 3] },
      { role: 'decoy', tokens: [4] },
    ]);
    expect(m.text).toBe('The old grey dog slowly ate.');
  });

  it('distinguishes repeated phrases', () => {
    const m = modelOf('the dog saw [the dog]');
    expect(m.segments[0].tokens).toEqual([3, 4]);
    expect(selectionToSpans(m, [0, 1])).toEqual([{ offset: 0, length: 7 }]);
    expect(selectionToSpans(m, [3, 4])).toEqual([{ offset: 12, length: 7 }]);
  });

  it('may span several units, and may cut through punctuation', () => {
    expect(modelOf('[One. § Two.] § Three.', 'sentence').segments[0].tokens).toEqual([0, 1]);
    expect(modelOf('the [Local Aid Plan (LAP]) began').segments[0].tokens).toEqual([1, 2, 3, 4]);
  });
});

describe('selection', () => {
  it('canonicalizes to ascending, unique, existing indices', () => {
    expect(canonicalizeSelection(modelOf('a b c'), [2, 0, 2, -1, 3, 0.5, NaN])).toEqual([0, 2]);
  });

  it('word: joins neighbours across punctuation but not across lines', () => {
    const m = modelOf('rain, hail. Snow\nfell again');
    expect(selectedSegments(m, [2, 0, 1, 3])).toEqual(['rain, hail. Snow', 'fell']);
    expect(spanTexts(m, [0, 2, 3, 4])).toEqual(['rain', 'Snow', 'fell again']);
    expect(selectionToSpans(m, [])).toEqual([]);
  });

  it('sentence: one string per unit, with spans joined when nothing lies between', () => {
    const m = modelOf('“One.” § Two! § … § Three.\nFour.', 'sentence');
    expect(selectedSegments(m, [0, 1, 2, 3])).toEqual(['“One.”', 'Two!', 'Three.', 'Four.']);
    expect(spanTexts(m, [0, 1, 2, 3])).toEqual(['“One.” Two!', 'Three.', 'Four.']);
  });

  it('partly selected units show only their tokens and yield no string', () => {
    const m = modelOf('One, two three. § Four.', 'sentence');
    expect(spanTexts(m, [0, 1, 3])).toEqual(['One, two', 'Four.']);
    expect(selectedSegments(m, [0, 1, 3])).toEqual(['Four.']);
  });

  it('paragraph: a unit may contain line breaks', () => {
    const m = modelOf('Ada:\nHello.\n\nBen: Hi.', 'paragraph');
    expect(selectedSegments(m, [0, 1])).toEqual(['Ada:\nHello.']);
  });

  it('counts UTF-16 code units', () => {
    expect(selectionToSpans(modelOf('🙂 𝒳yz ok'), [0, 1])).toEqual([{ offset: 3, length: 7 }]);
  });
});

describe('authoring diagnostics', () => {
  it.each<[string, SelectionUnit, unknown[]]>([
    ['the [dog ran', 'word', [['error', 'unclosed-bracket', '[']]],
    ['the [dog\n\nran] off', 'word', [['error', 'unclosed-bracket', '['], ['error', 'unmatched-bracket', ']']]],
    ['the dog} ran', 'word', [['error', 'unmatched-bracket', '}']]],
    ['[the {old} dog]', 'word', [['error', 'nested-segment', '{old}']]],
    ['[dog|two words]', 'word', [['error', 'bad-label', '|']]],
    ['un[happy] dog', 'word', [['error', 'segment-splits-token', '[happy]']]],
    ['a dog[!]', 'word', [['error', 'empty-segment', '[!]']]],
    ['a dog{.}', 'word', [['warning', 'empty-segment', '{.}']]],
    ['a *dog ran', 'word', [['warning', 'unclosed-emphasis', '*']]],
    ['One. § Two.', 'word', [['warning', 'ignored-mark', '§']]],
    ['low-§income homes', 'sentence', [['error', 'boundary-in-token', '§']]],
    ['A [dog] ran.', 'sentence', [['error', 'segment-splits-unit', '[dog]']]],
    ['{A} [dog ran.]', 'sentence', [['warning', 'segment-splits-unit', '{A}'], ['warning', 'segment-splits-unit', '[dog ran.]']]],
    ['A <<dog>> ran.', 'sentence', [['warning', 'segment-splits-unit', '<<dog>>']]],
    ['… ! …', 'word', [['error', 'empty-passage', '\n… ! …']]],
  ])('%s (%s)', (passage, unit, expected) => expect(problems(passage, unit)).toEqual(expected));
});

describe('sections, scoring rules and targeted feedback', () => {
  const codes = (source: string) => parseTextSelection(source).diagnostics.map(d => [d.severity, d.code]);

  it('parses all four', () => {
    const { model, diagnostics } = parseTextSelection(`
      Two
      lines.
      ---
      The [dog|a] and the [cat|b] ran.
      ---
      all: Yes: both.
      >1: Two.
      found>0, errors=0: Some.
      : Look again.
      ---
      a & b: Animals.
    `);
    expect(diagnostics).toEqual([]);
    expect(model!.prompt).toMatch(/^Two\n\s+lines\.$/);
    expect(model!.scoring.map(r => [r.conditions, r.feedback])).toEqual([
      [[{ type: 'all' }], 'Yes: both.'],
      [[{ type: 'compare', variable: 'found', operator: '>', value: 1 }], 'Two.'],
      [[
        { type: 'compare', variable: 'found', operator: '>', value: 0 },
        { type: 'compare', variable: 'errors', operator: '=', value: 0 },
      ], 'Some.'],
      [[], 'Look again.'],
    ]);
    expect(model!.targetedFeedback).toMatchObject([{ labels: ['a', 'b'], feedback: 'Animals.' }]);
  });

  it('reports malformed sections', () => {
    expect(codes('Only a prompt')).toEqual([['error', 'no-passage']]);
    expect(codes('p\n---\nx\n---\n---\n---\n')).toEqual([['error', 'extra-section']]);
    expect(codes('p\n---\nx\n---\nno colon')).toEqual([['error', 'bad-rule']]);
    expect(codes('p\n---\nx\n---\nfond>1: x')).toEqual([['error', 'bad-condition']]);
    expect(codes('p\n---\nx\n---\n: x\nall: y')).toEqual([['warning', 'unreachable-rule']]);
    expect(codes('p\n---\n[x|a]\n---\n---\nb: y')).toEqual([['error', 'unknown-label']]);
  });
});

describe('grammar as a registered format', () => {
  const { parse: parseFormat } = getParserForExtension('textSelectionpeg')!;

  it('has a template without mistakes', () => {
    expect(parseTextSelection(pegTemplates.textSelectionpeg!).diagnostics).toEqual([]);
  });

  it('throws the first error, with its location, for the editor and preview', () => {
    expect(() => parseFormat('P\n---\na *b\nthe [dog\n\ncat}')).toThrow(expect.objectContaining({
      message: expect.stringContaining('"[" has no matching "]"'),
      location: expect.objectContaining({
        start: { offset: 15, line: 4, column: 5 },
        end: { offset: 16, line: 4, column: 6 },
      }),
    }));
    expect(() => parseFormat('P\n---\na *b')).not.toThrow();
  });

  it('keeps diagnostic positions when stray delimiters join the text around them', () => {
    expect(problems('a *dog [ran')).toEqual([['error', 'unclosed-bracket', '['], ['warning', 'unclosed-emphasis', '*']]);
  });
});
