// packages/shared/components/blocks/language-arts/TextSelection/passage.test.ts
import { describe, expect, it } from 'vitest';
import { getParserForExtension, pegTemplates } from '@/generated/parserRegistry';
import { buildActivity, parse } from './passage';
import { build, passageOf, PASSAGES, randomizer, selectableTexts, tokenTexts } from './testPassages';
import type { InlineNode, PickRule, TextBlock } from './model';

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
  it('recognises text blocks without needing blank lines between them', () => {
    const m = passageOf('# Tides\nThe sea rises.\n- Spring\n  tide\n2) Neap\nAfter the list.\n> Quoted\n> twice\n\nEnd.');
    expect(m.textBlocks.map(b => b.type)).toEqual(
      ['heading', 'paragraph', 'listItem', 'listItem', 'paragraph', 'blockquote', 'paragraph']);
    expect(m.displayText).toBe('Tides\n\nThe sea rises.\n\nSpring\ntide\n\nNeap\n\nAfter the list.\n\nQuoted\ntwice\n\nEnd.');
    expect(m.textBlocks[3]).toMatchObject({ ordinal: 2 });
  });

  it('keeps line breaks, and collapses blank lines and spaces', () => {
    expect(passageOf('  One  two \nthree\n\n\n\tfour').displayText).toBe('One two\nthree\n\nfour');
  });

  it('treats a bullet character as a list marker, but not a year', () => {
    expect(passageOf('• Rain\n1984. It began.').textBlocks.map(b => b.type)).toEqual(['listItem', 'paragraph']);
  });

  it('gives every node source and display ranges', () => {
    const passage = '> The *very [old|age] dog*\n> slept, it **snored**.';
    const source = `Prompt\n---\n${passage}`;
    const m = passageOf(passage);
    const seen: Record<string, [string, string]> = {};
    const visit = (n: InlineNode | TextBlock) => {
      seen[n.type] = [source.slice(n.source.start, n.source.end), m.displayText.slice(n.display.start, n.display.end)];
      if ('children' in n) n.children.forEach(visit);
    };
    m.textBlocks.forEach(visit);
    expect(seen).toMatchObject({
      blockquote: [passage, 'The very old dog\nslept, it snored.'],
      emphasis: ['*very [old|age] dog*', 'very old dog'],
      key: ['[old|age]', 'old'],
      strong: ['**snored**', 'snored'],
    });
  });

  it('tiles each text block with its leaves', () => {
    for (const passage of ['a § *b* § [ c ] § ', '§ x §\n § y', 'one ![i](i.png) two', '{}one {} two', '![i](i.png)']) {
      const { textBlocks, displayText } = build(`${passage}\n\nlast`, 'between-cuts').activity!.passage;
      for (const textBlock of textBlocks) {
        const drawn = leaves(textBlock.children).map(n => displayText.slice(n.display.start, n.display.end)).join('');
        expect(drawn).toBe(displayText.slice(textBlock.display.start, textBlock.display.end));
      }
      expect(displayText).not.toMatch(/ {2}| \n|\n /);
    }
  });

  it('handles escapes, nested emphasis and literal asterisks', () => {
    expect(passageOf(String.raw`\[pause\] \§ a\b \*x\* 2 * 3 snake_case_name ***both*** *in **out***`).displayText)
      .toBe('[pause] § a\\b *x* 2 * 3 snake_case_name both in out');
  });

  it('accepts CRLF with correct source ranges', () => {
    const source = 'P\r\n---\r\nOne\r\n[two]\r\n';
    const { tree } = parse(source);
    const { displayText, textBlocks } = buildActivity(tree, { pick: 'piece', categories: [] }).activity!.passage;
    expect(displayText).toBe('One\ntwo');
    const at = textBlocks[0].children[2].source;
    expect(source.slice(at.start, at.end)).toBe('[two]');
  });
});

describe('links and images', () => {
  it('leave the words as if they were plain text', () => {
    const plain = passageOf('See the full report now.');
    const linked = passageOf('See ![logo](a.png) the [full *report*](https://example.org/a_b?c=*) now.\n\n![end](b.png)');
    expect(linked.displayText).toBe(plain.displayText);
    expect(linked.tokens).toEqual(plain.tokens);
  });

  it.each([
    [String.raw`![a\]b](x)`, 'a]b'],
    [String.raw`![a\*b](x)`, 'a*b'],
    [String.raw`![a\b [c](x)`, String.raw`a\b [c`],
  ])('reads escapes in the alt text of %s', (image, alt) => {
    const p = passageOf(`See ${image}.`);
    expect(p.textBlocks[0].children[1]).toMatchObject({ type: 'image', alt, src: 'x' });
    expect(tokenTexts(p)).toEqual(['See']);
  });

  it('can be inside a key span', () => {
    const m = passageOf('Read [[this page](x.html)|page] first.');
    expect(m.key).toEqual([{ role: 'required', id: 'page', first: 1, last: 2 }]);
  });

  it('are not confused with a required key span before a parenthesis', () => {
    expect(problems('[Rain](or snow) fell.')).toEqual([['error', 'bad-link', '[Rain](']]);
    expect(passageOf(String.raw`[Rain]\(or snow) fell. [Hail] (ice)`).key).toHaveLength(2);
  });
});

describe('the token rule for words', () => {
  // StoredSelections hold SpanIds made from these Tokens, so a changed row can orphan them.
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
  ])('%s', (passage, expected) => expect(tokenTexts(passageOf(passage))).toEqual(expected));

  it('ignores markup inside a word', () => expect(tokenTexts(passageOf('re*cord*ing'))).toEqual(['recording']));
});

describe('selectable spans', () => {
  const passage = '# Frogs\nAda:\nFrogs sing. § They “sleep.” §\n…\n\nBen: Do they?';

  it('between-cuts: cuts, line breaks and text blocks are boundaries', () => {
    const p = passageOf(passage, 'between-cuts');
    expect(selectableTexts(p)).toEqual(['Frogs', 'Ada:', 'Frogs sing.', 'They “sleep.”', 'Ben: Do they?']);
    expect(p.displayText).not.toContain('§');
  });

  it('a cut at the end of a line or text block is redundant', () => {
    const bare = passageOf('One.\nTwo. § Three.\n\nFour.', 'between-cuts');
    const cut = passageOf('One. §\nTwo. § Three. §\n\nFour. §', 'between-cuts');
    expect([cut.displayText, cut.tokens, cut.selectableSpans]).toEqual([bare.displayText, bare.tokens, bare.selectableSpans]);
  });

  it('includes attached punctuation, not what stands apart', () => {
    expect(selectableTexts(passageOf('🙂 (“Why?”) … § Because — § so.', 'between-cuts'))).toEqual(['(“Why?”)', 'Because', 'so.']);
  });

  it('block: a turn of several lines is one, and so is each paragraph of a quote', () => {
    expect(selectableTexts(passageOf('# Frogs\nAda:\nFrogs sing.\n\nBen: Do they?\n> One.\n>\n> Two.', 'block')))
      .toEqual(['Frogs', 'Ada:\nFrogs sing.', 'Ben: Do they?', 'One.', 'Two.']);
  });

  it('piece: each word, without punctuation', () => {
    expect(selectableTexts(passageOf('Frogs sing, loudly.'))).toEqual(['Frogs', 'sing', 'loudly']);
  });

  it('bracketed: only what is in brackets, without punctuation', () => {
    const p = passageOf('I [went home.] to {the} ~~right~~ home.', 'bracketed');
    expect(selectableTexts(p)).toEqual(['went home', 'the', 'right']);
    expect(p.selectableSpans.map(c => c.role)).toEqual(['required', 'optional', 'decoy']);
  });

  it('have the role of what they contain', () => {
    const p = passageOf('[a b] {c} § {d} § {e} f § ~~g~~ {h} i § [j § k] {l} § m', 'between-cuts');
    expect(p.selectableSpans.map(c => c.role)).toEqual(
      ['required', 'optional', 'neutral', 'decoy', 'required', 'required', 'neutral']);
  });
});

describe.each(PASSAGES)('invariants of the passage: %s', (_, { displayText, textBlocks, tokens, selectableSpans, key }) => {
  it('tokens are ascending, without whitespace, each in one text block', () => {
    tokens.forEach(({ start, end, textBlock }, i) => {
      expect(displayText.slice(start, end)).toMatch(/^\S+$/);
      expect(start).toBeGreaterThanOrEqual(i ? tokens[i - 1].end : 0);
      expect(textBlocks[textBlock].display.start <= start && end <= textBlocks[textBlock].display.end).toBe(true);
    });
  });

  it('selectable spans are disjoint, ascending, each in one text block', () => {
    selectableSpans.forEach(({ first, last, start, end }, i) => {
      expect(first).toBeGreaterThan(i ? selectableSpans[i - 1].last : -1);
      expect(last).toBeGreaterThanOrEqual(first);
      expect(tokens[first].textBlock).toBe(tokens[last].textBlock);
      expect(start <= tokens[first].start && tokens[last].end <= end).toBe(true);
    });
  });

  it('a selectable span with required text has otherwise only optional text', () => {
    for (const { first, last, role } of selectableSpans) {
      if (role !== 'required') continue;
      for (let i = first; i <= last; i++) {
        expect(key.some(keySpan => keySpan.role !== 'decoy' && keySpan.first <= i && i <= keySpan.last)).toBe(true);
      }
    }
  });
});

describe('another block\'s text', () => {
  const activityOfText = (text: string, pick: PickRule = 'piece') =>
    buildActivity(text, { pick, categories: [] }).activity;

  it('becomes paragraphs without a key, and nothing in it is markup', () => {
    const { prompt, passage, rules, feedback } = activityOfText('# A [b] § *c*\r\nd\n \n\n---\n\\e')!;
    expect(passage.displayText).toBe('# A [b] § *c*\nd\n\n---\n\\e');
    expect(passage.textBlocks.map(b => b.type)).toEqual(['paragraph', 'paragraph']);
    expect([prompt, passage.key, rules, feedback]).toEqual(['', [], [], []]);
  });

  it.each(['\n', '\r', '\r\n'])('has the line ends of authored passages: %j', newline => {
    for (const [text, pick] of [[`a${newline}b`, 'between-cuts'], [`a${newline}${newline}b`, 'block']] as const) {
      const { passage } = activityOfText(text, pick)!;
      expect(selectableTexts(passage)).toEqual(['a', 'b']);
      expect(passage.displayText).toBe(passageOf(text, pick).displayText);
    }
  });

  it('is cut at line breaks only, and may be empty', () => {
    expect(selectableTexts(activityOfText('One § two.\nThree.', 'between-cuts')!.passage)).toEqual(['One § two.', 'Three.']);
    expect(activityOfText('')!.passage).toMatchObject({ displayText: '', tokens: [], selectableSpans: [] });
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
    expect(p.displayText).toBe('The old grey dog slowly ate it.');
  });

  it('may span several selectable spans, and may cut through punctuation', () => {
    expect(passageOf('[One. § Two.] § Three.', 'between-cuts').key).toMatchObject([{ first: 0, last: 1 }]);
    expect(passageOf('the [Local Aid Plan (LAP]) began').key).toMatchObject([{ first: 1, last: 4 }]);
  });
});

describe('where notations meet', () => {
  const roles = (body: string) => passageOf(body).key.map(keySpan => keySpan.role);

  it.each([
    ['[text](x.html)', 'text', []],
    ['[text] (aside)', 'text (aside)', ['required']],
    ['[text]\\(aside)', 'text(aside)', ['required']],
    ['[[text](x.html)]', 'text', ['required']],
    ['[a\\|b]', 'a|b', ['required']],
    ['a | b', 'a | b', []],
    ['~~text~~ and ~5', 'text and ~5', ['decoy']],
    ['\\~~text\\~~', '~~text~~', []],
    ['<<text>> 1 << 2 a<b _c_', '<<text>> 1 << 2 a<b _c_', []],
    ['*a ~~b~~ [c]*', 'a b c', ['decoy', 'required']],
  ])('%s', (body, text, expected) => {
    expect(passageOf(body).displayText).toBe(text);
    expect(roles(body)).toEqual(expected);
  });

  it('shows emphasis that crosses a bracket literally', () => {
    const { activity, diagnostics } = build('[a *b] c*');
    expect(diagnostics.map(d => [d.severity, d.code])).toEqual([['warning', 'unclosed-emphasis']]);
    expect(activity!.passage.displayText).toBe('a *b c*');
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
    ['[a|x] [b|x]', 'piece', [['error', 'duplicate-span-id', '[b|x]']]],
    ['[a|:opinion]', 'piece', [['error', 'undeclared-category', '[a|:opinion]']]],
    ['un[happy] dog', 'piece', [['error', 'split-token', '[happy]']]],
    ['low-§income homes', 'between-cuts', [['error', 'split-token', '§']]],
    ['a dog[!]', 'piece', [['error', 'empty-span', '[!]']]],
    ['a dog{.}~~,~~', 'piece', [['warning', 'empty-span', '{.}'], ['warning', 'empty-span', '~~,~~']]],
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

  it('reports a bad selectable span once, however many key spans are in it', () => {
    const keyRuns = Array.from({ length: 100 }, (_, i) => `[a${i}]`).join(' ');
    expect(problems(`${keyRuns} x`, 'block')).toEqual([['error', 'unanswerable', '[a0]']]);
  });

  it('an error means no activity', () => {
    expect(build('un[happy]').activity).toBeNull();
    expect(build('One. § Two.').activity).not.toBeNull();
  });
});

describe('sections, scoring rules and properties by ID', () => {
  const read = (source: string) => {
    const { tree, diagnostics } = parse(source);
    const model = buildActivity(tree, { pick: 'piece', categories: [] });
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
    expect(codes('p\n---\n[x|a]\n---\n---\nb: y')).toEqual([['error', 'unknown-span-id']]);
  });

  it.each([
    ['brackets', `${'['.repeat(8000)}x${']'.repeat(8000)}`],
    ['emphasis', '*a '.repeat(20000)],
  ])('reports %s nested too deeply', (_, passage) => {
    expect(codes(`P\n---\n${passage}`)).toEqual([['error', 'too-deep']]);
  });

  it('never throws, whatever the characters', () => {
    const random = randomizer(11);
    const symbols = [
      '[', ']', '{', '}', '~', '~~', '*', '**', '|', ':', '§', '\\', '!', '(', ')', '>', '-', '#',
      ' ', '\n', '\n---\n', 'a', 'bc', '1.', '<<', '>>',
    ];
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
    expect(buildActivity(tree, { pick: 'piece', categories: [] }).diagnostics).toEqual([]);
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
