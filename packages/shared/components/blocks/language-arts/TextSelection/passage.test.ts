// packages/shared/components/blocks/language-arts/TextSelection/passage.test.ts
import { describe, expect, it } from 'vitest';
import { getParserForExtension, pegTemplates } from '@/generated/parserRegistry';
import { buildActivity, parse } from './passage';
import { build, choiceTexts, passageOf, PASSAGES, pieceTexts, randomizer } from './testPassages';
import type { Block, InlineNode, PickRule } from './types';

const CATEGORIES = ['claim', 'evidence'];

/** [severity, code, source text] of every diagnostic. */
function problems(body: string, pick?: PickRule) {
  const source = `Prompt\n---\n${body}`;
  return build(body, pick, CATEGORIES).diagnostics.map(d =>
    [d.severity, d.code, source.slice(d.source.start, d.source.end)]);
}

const leaves = (nodes: InlineNode[]): InlineNode[] =>
  nodes.flatMap(n => ('children' in n ? leaves(n.children) : [n]));

describe('document tree and display text', () => {
  it('recognises blocks without needing blank lines between them', () => {
    const m = passageOf('# Tides\nThe sea rises.\n- Spring\n  tide\n2) Neap\nAfter the list.\n> Quoted\n> twice\n\nEnd.');
    expect(m.blocks.map(b => b.type)).toEqual(
      ['heading', 'paragraph', 'listItem', 'listItem', 'paragraph', 'blockquote', 'paragraph']);
    expect(m.text).toBe('Tides\n\nThe sea rises.\n\nSpring\ntide\n\nNeap\n\nAfter the list.\n\nQuoted\ntwice\n\nEnd.');
    expect(m.blocks[3]).toMatchObject({ ordinal: 2 });
  });

  it('keeps line breaks, and collapses blank lines and spaces', () => {
    expect(passageOf('  One  two \nthree\n\n\n\tfour').text).toBe('One two\nthree\n\nfour');
  });

  it('treats a bullet character as a list marker, but not a year', () => {
    expect(passageOf('• Rain\n1984. It began.').blocks.map(b => b.type)).toEqual(['listItem', 'paragraph']);
  });

  it('gives every node source and display ranges', () => {
    const passage = '> The *very [old|age] dog*\n> slept, it **snored**.';
    const source = `Prompt\n---\n${passage}`;
    const m = passageOf(passage);
    const seen: Record<string, [string, string]> = {};
    const visit = (n: InlineNode | Block) => {
      seen[n.type] = [source.slice(n.source.start, n.source.end), m.text.slice(n.display.start, n.display.end)];
      if ('children' in n) n.children.forEach(visit);
    };
    m.blocks.forEach(visit);
    expect(seen).toMatchObject({
      blockquote: [passage, 'The very old dog\nslept, it snored.'],
      emphasis: ['*very [old|age] dog*', 'very old dog'],
      key: ['[old|age]', 'old'],
      strong: ['**snored**', 'snored'],
    });
  });

  it('tiles each block with its leaves', () => {
    for (const passage of ['a § *b* § [ c ] § ', '§ x §\n § y', 'one ![i](i.png) two', '{}one {} two', '![i](i.png)']) {
      const { blocks, text } = build(`${passage}\n\nlast`, 'between-cuts').activity!.passage;
      for (const block of blocks) {
        const drawn = leaves(block.children).map(n => text.slice(n.display.start, n.display.end)).join('');
        expect(drawn).toBe(text.slice(block.display.start, block.display.end));
      }
      expect(text).not.toMatch(/ {2}| \n|\n /);
    }
  });

  it('handles escapes, nested emphasis and literal asterisks', () => {
    expect(passageOf(String.raw`\[pause\] \§ a\b \*x\* 2 * 3 snake_case_name ***both*** *in **out***`).text)
      .toBe('[pause] § a\\b *x* 2 * 3 snake_case_name both in out');
  });

  it('accepts CRLF with correct source ranges', () => {
    const source = 'P\r\n---\r\nOne\r\n[two]\r\n';
    const { tree } = parse(source);
    const { text, blocks } = buildActivity(tree, { piece: 'word', pick: 'piece', categories: [] }).activity!.passage;
    expect(text).toBe('One\ntwo');
    const at = blocks[0].children[2].source;
    expect(source.slice(at.start, at.end)).toBe('[two]');
  });
});

describe('links and images', () => {
  it('leave the words as if they were plain text', () => {
    const plain = passageOf('See the full report now.');
    const linked = passageOf('See ![logo](a.png) the [full *report*](https://example.org/a_b?c=*) now.\n\n![end](b.png)');
    expect(linked.text).toBe(plain.text);
    expect(linked.pieces).toEqual(plain.pieces);
  });

  it.each([
    [String.raw`![a\]b](x)`, 'a]b'],
    [String.raw`![a\*b](x)`, 'a*b'],
    [String.raw`![a\b [c](x)`, String.raw`a\b [c`],
  ])('reads escapes in the alt text of %s', (image, alt) => {
    const p = passageOf(`See ${image}.`);
    expect(p.blocks[0].children[1]).toMatchObject({ type: 'image', alt, src: 'x' });
    expect(pieceTexts(p)).toEqual(['See']);
  });

  it('can be inside a key run', () => {
    const m = passageOf('Read [[this page](x.html)|page] first.');
    expect(m.key).toEqual([{ role: 'required', id: 'page', first: 1, last: 2 }]);
  });

  it('are not confused with a required run before a parenthesis', () => {
    expect(problems('[Rain](or snow) fell.')).toEqual([['error', 'bad-link', '[Rain](']]);
    expect(passageOf(String.raw`[Rain]\(or snow) fell. [Hail] (ice)`).key).toHaveLength(2);
  });
});

describe('the piece rule for words', () => {
  // Stored answers name words, so a changed row can orphan them.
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
    ['v1.2, 3.5.1, 1,2 and a.b', ['v1.2', '3.5.1', '1,2', 'and', 'a', 'b']],
    ['50 % of $x and 5%', ['50', 'of', 'x', 'and', '5%']],
    ['… • & 🙂 ❤️ yes', ['yes']],
  ])('%s', (passage, expected) => expect(pieceTexts(passageOf(passage))).toEqual(expected));

  it('ignores markup inside a word', () => expect(pieceTexts(passageOf('re*cord*ing'))).toEqual(['recording']));
});

describe('choices', () => {
  const passage = '# Frogs\nAda:\nFrogs sing. § They “sleep.” §\n…\n\nBen: Do they?';

  it('between-cuts: cuts, line breaks and blocks are boundaries', () => {
    const p = passageOf(passage, 'between-cuts');
    expect(choiceTexts(p)).toEqual(['Frogs', 'Ada:', 'Frogs sing.', 'They “sleep.”', 'Ben: Do they?']);
    expect(p.text).not.toContain('§');
  });

  it('a cut at the end of a line or block is redundant', () => {
    const bare = passageOf('One.\nTwo. § Three.\n\nFour.', 'between-cuts');
    const cut = passageOf('One. §\nTwo. § Three. §\n\nFour. §', 'between-cuts');
    expect([cut.text, cut.pieces, cut.choices]).toEqual([bare.text, bare.pieces, bare.choices]);
  });

  it('includes attached punctuation, not what stands apart', () => {
    expect(choiceTexts(passageOf('🙂 (“Why?”) … § Because — § so.', 'between-cuts'))).toEqual(['(“Why?”)', 'Because', 'so.']);
  });

  it('block: a turn of several lines is one, and so is each paragraph of a quote', () => {
    expect(choiceTexts(passageOf('# Frogs\nAda:\nFrogs sing.\n\nBen: Do they?\n> One.\n>\n> Two.', 'block')))
      .toEqual(['Frogs', 'Ada:\nFrogs sing.', 'Ben: Do they?', 'One.', 'Two.']);
  });

  it('piece: each word, without punctuation', () => {
    expect(choiceTexts(passageOf('Frogs sing, loudly.'))).toEqual(['Frogs', 'sing', 'loudly']);
  });

  it('bracketed: only what is in brackets, without punctuation', () => {
    const p = passageOf('I [went home.] to {the} ~~right~~ home.', 'bracketed');
    expect(choiceTexts(p)).toEqual(['went home', 'the', 'right']);
    expect(p.choices.map(c => c.role)).toEqual(['required', 'optional', 'decoy']);
  });

  it('have the role of what they contain', () => {
    const p = passageOf('[a b] {c} § {d} § {e} f § ~~g~~ {h} i § [j § k] {l} § m', 'between-cuts');
    expect(p.choices.map(c => c.role)).toEqual(
      ['required', 'optional', 'neutral', 'decoy', 'required', 'required', 'neutral']);
  });
});

describe.each(PASSAGES)('invariants of the passage: %s', (_, { text, blocks, pieces, choices, key }) => {
  it('pieces are ascending, without whitespace, each in one block', () => {
    pieces.forEach(({ start, end, block }, i) => {
      expect(text.slice(start, end)).toMatch(/^\S+$/);
      expect(start).toBeGreaterThanOrEqual(i ? pieces[i - 1].end : 0);
      expect(blocks[block].display.start <= start && end <= blocks[block].display.end).toBe(true);
    });
  });

  it('choices are disjoint, ascending, each in one block', () => {
    choices.forEach(({ first, last, start, end }, i) => {
      expect(first).toBeGreaterThan(i ? choices[i - 1].last : -1);
      expect(last).toBeGreaterThanOrEqual(first);
      expect(pieces[first].block).toBe(pieces[last].block);
      expect(start <= pieces[first].start && pieces[last].end <= end).toBe(true);
    });
  });

  it('a choice with required text has otherwise only optional text', () => {
    for (const { first, last, role } of choices) {
      if (role !== 'required') continue;
      for (let i = first; i <= last; i++) {
        expect(key.some(run => run.role !== 'decoy' && run.first <= i && i <= run.last)).toBe(true);
      }
    }
  });
});

describe('another block\'s text', () => {
  const activityOfText = (text: string, pick: PickRule = 'piece') =>
    buildActivity(text, { piece: 'word', pick, categories: [] }).activity;

  it('becomes paragraphs without a key, and nothing in it is markup', () => {
    const { prompt, passage, rules, feedback } = activityOfText('# A [b] § *c*\r\nd\n \n\n---\n\\e')!;
    expect(passage.text).toBe('# A [b] § *c*\nd\n\n---\n\\e');
    expect(passage.blocks.map(b => b.type)).toEqual(['paragraph', 'paragraph']);
    expect([prompt, passage.key, rules, feedback]).toEqual(['', [], [], []]);
  });

  it.each(['\n', '\r', '\r\n'])('has the line ends of authored passages: %j', newline => {
    for (const [text, pick] of [[`a${newline}b`, 'between-cuts'], [`a${newline}${newline}b`, 'block']] as const) {
      const { passage } = activityOfText(text, pick)!;
      expect(choiceTexts(passage)).toEqual(['a', 'b']);
      expect(passage.text).toBe(passageOf(text, pick).text);
    }
  });

  it('is cut at line breaks only, and may be empty', () => {
    expect(choiceTexts(activityOfText('One § two.\nThree.', 'between-cuts')!.passage)).toEqual(['One § two.', 'Three.']);
    expect(activityOfText('')!.passage).toMatchObject({ text: '', pieces: [], choices: [] });
    expect(activityOfText('[a]', 'bracketed')).toBeNull();
  });
});

describe('answer key', () => {
  it('reads roles, IDs and categories', () => {
    const p = passageOf('{The} [old grey dog|subject] ~~slowly|:claim~~ [ate|v:evidence] [it| x ].', 'piece', CATEGORIES);
    expect(p.key).toEqual([
      { role: 'optional', first: 0, last: 0 },
      { role: 'required', id: 'subject', first: 1, last: 3 },
      { role: 'decoy', category: 'claim', first: 4, last: 4 },
      { role: 'required', id: 'v', category: 'evidence', first: 5, last: 5 },
      { role: 'required', id: 'x', first: 6, last: 6 },
    ]);
    expect(p.text).toBe('The old grey dog slowly ate it.');
  });

  it('may span several choices, and may cut through punctuation', () => {
    expect(passageOf('[One. § Two.] § Three.', 'between-cuts').key).toMatchObject([{ first: 0, last: 1 }]);
    expect(passageOf('the [Local Aid Plan (LAP]) began').key).toMatchObject([{ first: 1, last: 4 }]);
  });
});

describe('where notations meet', () => {
  const roles = (body: string) => passageOf(body).key.map(run => run.role);

  it.each([
    ['[text](x.html)', 'text', []],
    ['[text] (aside)', 'text (aside)', ['required']],
    ['[text]\\(aside)', 'text(aside)', ['required']],
    ['[[text](x.html)]', 'text', ['required']],
    ['[a\\|b]', 'a|b', ['required']],
    ['a | b', 'a | b', []],
    ['~~text~~ and ~5', 'text and ~5', ['decoy']],
    ['\\~~text\\~~', '~~text~~', []],
    ['\\<<text>> 1 << 2 a<b _c_', '<<text>> 1 << 2 a<b _c_', []],
    ['*a ~~b~~ [c]*', 'a b c', ['decoy', 'required']],
  ])('%s', (body, text, expected) => {
    expect(passageOf(body).text).toBe(text);
    expect(roles(body)).toEqual(expected);
  });

  it('shows emphasis that crosses a bracket literally', () => {
    const { activity, diagnostics } = build('[a *b] c*');
    expect(diagnostics.map(d => [d.severity, d.code])).toEqual([['warning', 'unclosed-emphasis']]);
    expect(activity!.passage.text).toBe('a *b c*');
    expect(activity!.passage.key).toMatchObject([{ first: 0, last: 1 }]);
  });
});

describe('authoring diagnostics', () => {
  it.each<[string, PickRule, unknown[]]>([
    ['the [dog ran', 'piece', [['error', 'unclosed-bracket', '[']]],
    ['the ~~dog ran', 'piece', [['error', 'unclosed-bracket', '~~']]],
    ['the [dog\n\nran] off', 'piece', [['error', 'unclosed-bracket', '['], ['error', 'unmatched-bracket', ']']]],
    ['the dog} ran', 'piece', [['error', 'unmatched-bracket', '}']]],
    ['[a [b] c]', 'piece', [['error', 'nested-brackets', '[b]']]],
    ['{a [b]}', 'piece', [['error', 'nested-brackets', '[b]']]],
    ['[a *~~b~~*]', 'piece', [['error', 'nested-brackets', '~~b~~']]],
    ['[a|b|c]', 'piece', [['error', 'bad-suffix', '|']]],
    ['[dog|two words]', 'piece', [['error', 'bad-suffix', '|']]],
    ['[dog|]', 'piece', [['error', 'bad-suffix', '|']]],
    ['[dog|id:]', 'piece', [['error', 'bad-suffix', '|']]],
    ['[a|x] [b|x]', 'piece', [['error', 'duplicate-id', '[b|x]']]],
    ['[a|:opinion]', 'piece', [['error', 'undeclared-category', '[a|:opinion]']]],
    ['un[happy] dog', 'piece', [['error', 'split-piece', '[happy]']]],
    ['low-§income homes', 'between-cuts', [['error', 'split-piece', '§']]],
    ['a dog[!]', 'piece', [['error', 'empty-run', '[!]']]],
    ['a dog{.}~~,~~', 'piece', [['warning', 'empty-run', '{.}'], ['warning', 'empty-run', '~~,~~']]],
    ['a <<dog>> ran', 'piece', [['error', 'old-decoy', '<<']]],
    ['a *dog ran', 'piece', [['warning', 'unclosed-emphasis', '*']]],
    ['One. § Two.', 'piece', [['warning', 'ignored-cut', '§']]],
    ['A dog ran.', 'bracketed', [['error', 'no-brackets', 'A dog ran.']]],
    ['… ! …', 'piece', [['error', 'empty-passage', '… ! …']]],
    // No answer could be right
    ['A [dog] ran.', 'between-cuts', [['error', 'unanswerable', '[dog]']]],
    ['[a § b] x', 'between-cuts', [['error', 'unanswerable', '[a § b]']]],
    ['[a] ~~b~~', 'block', [['error', 'unanswerable', '[a]']]],
    ['[a|:claim] {and} [b|:evidence]', 'block', [['error', 'two-categories', '[b|:evidence]']]],
    ['[a] [b] x', 'block', [['error', 'unanswerable', '[a]']]],
    // Fine
    ['[a § b] {x}', 'between-cuts', []],
    ['[a|:claim] {and} [b]', 'block', []],
    ['{A} dog ran. § ~~A~~ dog.', 'between-cuts', []],
  ])('%s (%s)', (passage, pick, expected) => expect(problems(passage, pick)).toEqual(expected));

  it('reports a bad choice once, however many runs are in it', () => {
    const runs = Array.from({ length: 100 }, (_, i) => `[a${i}]`).join(' ');
    expect(problems(`${runs} x`, 'block')).toEqual([['error', 'unanswerable', '[a0]']]);
  });

  it('names the new notation when it meets the old one', () => {
    expect(build('a <<dog>> ran').diagnostics[0].message).toContain('~~decoy~~');
  });

  it('an error means no activity', () => {
    expect(build('un[happy]').activity).toBeNull();
    expect(build('One. § Two.').activity).not.toBeNull();
  });
});

describe('sections, scoring rules and properties by ID', () => {
  const read = (source: string) => {
    const { tree, diagnostics } = parse(source);
    const model = buildActivity(tree, { piece: 'word', pick: 'piece', categories: [] });
    return { ...model, diagnostics: [...diagnostics, ...model.diagnostics] };
  };
  const codes = (source: string) => read(source).diagnostics.map(d => [d.severity, d.code]);

  it('parses all four', () => {
    const { activity, diagnostics } = read(`
      Two
      lines.
      ---
      The [dog|a] and the [cat|b] ran.
      ---
      all: Yes: both.
      found>0, errors=0: Some.
      : Look again.
      ---
      a & b: Animals.
    `);
    expect(diagnostics).toEqual([]);
    expect(activity!.prompt).toMatch(/^Two\n\s+lines\.$/);
    expect(activity!.rules).toEqual([
      { conditions: [{ type: 'all' }], feedback: 'Yes: both.' },
      {
        conditions: [
          { type: 'compare', variable: 'found', operator: '>', value: 0 },
          { type: 'compare', variable: 'errors', operator: '=', value: 0 },
        ],
        feedback: 'Some.',
      },
      { conditions: [], feedback: 'Look again.' },
    ]);
    expect(activity!.feedback).toEqual([{ ids: ['a', 'b'], text: 'Animals.' }]);
  });

  it('reports malformed sections', () => {
    expect(codes('Only a prompt')).toEqual([['error', 'no-passage']]);
    expect(codes('')).toEqual([['error', 'no-passage']]);
    expect(codes('p\n---\nx\n---\n---\n---\n')).toEqual([['error', 'extra-section']]);
    expect(codes('p\n---\nx\n---\nno colon')).toEqual([['error', 'bad-rule']]);
    expect(codes('p\n---\nx\n---\nfond>1: x')).toEqual([['error', 'bad-condition']]);
    expect(codes('p\n---\nx\n---\n>1: x')).toEqual([['error', 'bad-condition']]);
    expect(codes('p\n---\nx\n---\n: x\nall: y')).toEqual([['warning', 'unreachable-rule']]);
    expect(codes('p\n---\n[x|a]\n---\n---\nb: y')).toEqual([['error', 'unknown-id']]);
  });

  it.each([
    ['brackets', `${'['.repeat(8000)}x${']'.repeat(8000)}`],
    ['emphasis', '*a '.repeat(20000)],
  ])('reports %s nested too deeply', (_, passage) => {
    expect(codes(`P\n---\n${passage}`)).toEqual([['error', 'too-deep']]);
  });

  it('never throws, whatever the characters', () => {
    const random = randomizer(11);
    const symbols = ['[', ']', '{', '}', '~', '~~', '*', '**', '|', ':', '§', '\\', '!', '(', ')', '>', '-', '#', ' ', '\n', '\n---\n', 'a', 'bc', '1.', '<<', '>>'];
    for (let i = 0; i < 3000; i++) {
      const source = Array.from({ length: random(24) }, () => symbols[random(symbols.length)]).join('');
      expect(() => read(source), JSON.stringify(source)).not.toThrow();
    }
  });
});

describe('grammar as a registered format', () => {
  const { parse: parseFormat } = getParserForExtension('textSelectionpeg')!;

  it('has a template without mistakes', () => {
    const { tree, diagnostics } = parse(pegTemplates.textSelectionpeg!);
    expect(diagnostics).toEqual([]);
    expect(buildActivity(tree, { piece: 'word', pick: 'piece', categories: [] }).diagnostics).toEqual([]);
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
