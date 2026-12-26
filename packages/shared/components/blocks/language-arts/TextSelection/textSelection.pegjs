/*---
description: A passage in which learners select words, phrases, sentences or paragraphs, with an optional answer key, scoring rules and feedback
---*/
// packages/shared/components/blocks/language-arts/TextSelection/textSelection.pegjs
//
// The peggy grammar of an authored source (model.ts defines the term). The
// grammar turns the four sections of an authored source into a syntax tree,
// and reports syntax errors with their positions in the authored source.
// The grammar checks syntax only: validation.ts finds the mistakes that need
// the tokens and selectable spans. SimpleTextSelection.md describes the
// format for authors.
//
// The four sections are separated by --- lines: a prompt; the text to select
// in ("passage" in this grammar); scoring rules; properties by ID.
// Passage supports the documented Markdown subset and nonnested key spans.
// ]( always makes a link; ~~ always makes a decoy.
// Recovery returns diagnostics; default parsing throws the first error.
// Stateful reporting/opening rules must execute once, without backtracking:
// never in a lookahead, nor before something that can fail. Hence closing
// delimiters are optional, and "[" is one rule for both of its uses.

{
  const diagnostics = [];
  // Context that a PEG cannot express.
  let textBlock = null;  // the open text block; decides which next lines continue it
  let closer = null;     // what closes the innermost open bracket
  // Peggy counts braces inside strings too, so keep them paired in actions.
  const CLOSER = { '[': ']', '{': '}', '~~': '~~' };

  function here() {
    const { start, end } = range();
    return { start, end };
  }
  function report(severity, code, message, source = here()) {
    diagnostics.push({ severity, code, message, source });
  }
  /** For error(), which wants lines and columns. */
  function position(at) {
    const lines = input.slice(0, at).split('\n');
    return { offset: at, line: lines.length, column: lines[lines.length - 1].length + 1 };
  }
  const literal = (value, source = here()) => ({ type: 'text', value, source });

  /** Flatten what the inline rules return, joining adjacent text. */
  function inline(content) {
    const nodes = [];
    for (const node of [content].flat(Infinity).filter(Boolean)) {
      const last = nodes[nodes.length - 1];
      if (node.type === 'text' && last?.type === 'text') {
        last.value += node.value;
        last.source = { start: last.source.start, end: node.source.end };
      } else {
        nodes.push(node);
      }
    }
    return nodes;
  }

  function openBracket() {
    const open = { text: text(), source: here(), outer: closer };
    closer = CLOSER[open.text];
    return open;
  }
  /** A key node, or what was typed if the bracket is not closed. */
  function keyNode(role, open, content, suffix, closed) {
    closer = open.outer;
    if (!closed) {
      report(
        'error',
        'unclosed-bracket',
        `"${open.text}" has no matching "${CLOSER[open.text]}" in the same block. ` +
        'Close it, or escape it with a backslash.',
        open.source
      );
      return [literal(open.text, open.source), content];
    }
    const children = inline(content);
    for (const { source } of keyNodesIn(children)) {
      report(
        'error',
        'nested-brackets',
        'Key brackets cannot be nested. Mark adjacent parts separately: {the} [dog].',
        source
      );
    }
    return { type: 'key', role, ...suffix, children, source: here() };
  }
  /** The outermost ones only: each reports what is directly inside it. */
  function keyNodesIn(nodes) {
    return nodes.flatMap(node => (node.type === 'key' ? [node] : keyNodesIn(node.children ?? [])));
  }

  function emphasis(type, marker, content, closed) {
    if (closed) return { type, children: inline(content), source: here() };
    const { start } = here();
    const source = { start, end: start + marker.length };
    report(
      'warning',
      'unclosed-emphasis',
      `"${marker}" is shown literally because it is never closed. Escape it if that is intended.`,
      source
    );
    return [literal(marker, source), content];
  }
}

// ─── Sections ───────────────────────────────────────────────────────────────

TextSelection
  = prompt:Prompt
    passage:(Separator @Passage)?
    rules:(Separator @ScoringRules)?
    feedback:(Separator @Properties)?
    ExtraSections? {
      if (!passage) {
        report(
          'error',
          'no-passage',
          'Expected a prompt, a line containing only "---", then the passage.'
        );
      }
      const failure = diagnostics.find(d => d.severity === 'error');
      if (failure && !options.recover) {
        const { source: { start, end }, message } = failure;
        // In a Peggy location, `source` names the file. It is not known here.
        error(message, { source: undefined, start: position(start), end: position(end) });
      }
      const tree = { prompt, passage, rules: rules ?? [], feedback: feedback ?? [] };
      return { tree, diagnostics };
    }

Separator "a line containing only ---" = Indent "---" &LineEnd
Prompt "prompt" = RawLines { return text().trim(); }
ExtraSections = Separator ExtraSection (Separator RawLines)*
ExtraSection
  = RawLines {
      report(
        'error',
        'extra-section',
        'At most four sections: prompt, passage, scoring rules, properties by ID.'
      );
    }
RawLines = (!Separator RawLine)*
RawLine = [^\r\n]* NewLine / [^\r\n]+

// ─── Passage: text blocks ───────────────────────────────────────────────────

Passage "passage"
  = lines:(
      EmptyLine { return null; }
      / !Separator @TextBlock
    )* {
      const textBlocks = lines.filter(Boolean);
      const { start, end } = here();
      return { textBlocks, source: { start: textBlocks[0]?.source.start ?? start, end } };
    }

// A flat list: nesting shows only as the `indent` of a list item. The
// predicate sets `textBlock` for Continuation.
TextBlock
  = indent:Indent start:Offset kind:(Heading / Blockquote / ListItem / Paragraph)
    &{ textBlock = { ...kind, indent: indent.length }; return true; }
    content:Inline+ end:Offset LineEnd {
      const head = kind.type === 'listItem' ? textBlock : kind;
      return { ...head, children: inline(content), source: { start, end } };
    }

Heading "heading (# to ######)"
  = hashes:$"#"|1..6| Blank+ !LineEnd { return { type: 'heading', level: hashes.length }; }
Blockquote "quote (>)"
  = QuoteMarker !LineEnd { return { type: 'blockquote' }; }
ListItem "list item (-, *, +, • or 1.)"
  = ordinal:ListMarker Blank+ !LineEnd { return { type: 'listItem', ordinal }; }
Paragraph "paragraph"
  = !LineEnd { return { type: 'paragraph' }; }
ListMarker
  = [-*+•] { return null; }
  / digits:$[0-9]|1..3| [.)] { return Number(digits); }
QuoteMarker = ">" Blank*
// A bare ">" separates paragraphs of a quote.
EmptyLine = BlankLine / Indent QuoteMarker LineEnd

// The next line belongs to the same text block if it looks like it, by the
// kind of text block.
LineBreak "line break" = br:BreakNode next:Inline? { return [br, next]; }
BreakNode
  = Space* NewLine Continuation {
      const { start } = here();
      return { type: 'break', source: { start, end: start + 1 } };
    }
Continuation
  = &{ return textBlock.type === 'blockquote'; } Indent QuoteMarker !LineEnd
  / &{ return textBlock.type === 'paragraph'; } Indent !TextBlockStart
  / indent:Indent &{ return textBlock.type === 'listItem' && indent.length > textBlock.indent; } !TextBlockStart
TextBlockStart = LineEnd / Separator / Heading / QuoteMarker / ListItem

// ─── Passage: text inside a text block ──────────────────────────────────────

Inline
  = PlainText / Spaces / LineBreak / Escape / Cut / Image
  / RequiredOrLink / Optional / Decoy / Strong / Emphasis
  / UnmatchedBracket / Bar / LoneSymbol

PlainText "text" = [^\r\n\t\v\f\uFEFF\p{Z}\\§\[\]{}~|*!]u+ { return literal(text()); }
// A space or line break takes what follows into its own match, so that a "*"
// after a space can open emphasis but never closes it.
Spaces = space:SpaceText next:Inline? { return [space, next]; }
SpaceText = Space+ !(NewLine / EndOfFile) { return literal(text()); }
Escape "backslash escape" = character:EscapedCharacter { return literal(character); }
EscapedCharacter = "\\" @[!-/:-@\[-`{-~§]
Cut "cut (§)" = "§" { return { type: 'cut', source: here() }; }
Image "image: ![alt](url)"
  = "![" alt:(EscapedCharacter / [^\]\r\n])* "](" src:Url ")" {
      return { type: 'image', alt: alt.join(''), src, source: here() };
    }

// One rule: whether "[" opens a key span or a link is known only at the other end.
RequiredOrLink "[required] or [link](url)"
  = open:OpenSquare content:Inline* suffix:Suffix? close:CloseSquare? {
      if (!close?.link) return keyNode('required', open, content, suffix, close);
      closer = open.outer;
      const { href, end } = close.link;
      if (!href || suffix) {
        report(
          'error',
          'bad-link',
          'Text of the form [..](..) is a link, and this is not a valid one. ' +
          'To mark a required phrase before a parenthesis, write "\\(".',
          { start: open.source.start, end }
        );
      }
      return { type: 'link', href, children: inline(content), source: here() };
    }
OpenSquare = "[" { return openBracket(); }
CloseSquare = "]" link:LinkTarget? { return { link }; }
LinkTarget
  = start:Offset "(" href:Url ")" { return { href, end: start + 1 }; }
  / start:Offset &"(" { return { href: '', end: start + 1 }; }
// No spaces or parentheses in URLs (percent-encode them), so that a required
// phrase followed by a parenthetical is reported instead of becoming a link.
Url "URL without spaces or parentheses" = $[^\r\n\t\v\f\uFEFF\p{Z}()]u+

Optional "{optional}"
  = open:OpenCurly content:Inline* suffix:Suffix? close:"}"? {
      return keyNode('optional', open, content, suffix, close);
    }
OpenCurly = "{" { return openBracket(); }
Decoy "~~decoy~~"
  = open:OpenTildes content:Inline* suffix:Suffix? close:"~~"? {
      return keyNode('decoy', open, content, suffix, close);
    }
// The one key-span delimiter that opens and closes alike.
OpenTildes = &{ return closer !== '~~'; } "~~" { return openBracket(); }

Suffix "|id, |:category or |id:category" = "|" Blank* @SuffixNames Blank* &InnermostCloser
SuffixNames
  = id:Name category:(":" @Name)? { return { id, ...(category && { category }) }; }
  / ":" category:Name { return { category }; }
Name "name of letters, digits, - or _" = $[\p{L}\p{M}\p{N}_-]u+
ClosingBracket = "]" / "}" / "~~"
InnermostCloser = bracket:ClosingBracket &{ return bracket === closer; }

// Emphasis opens before, and closes after, something other than a space. It
// cannot outlast an enclosing bracket: no Inline matches the closer.
Strong "**strong**"
  = marker:"**" !Whitespace content:(Inline (!"**" @Inline)*)? close:"**"? {
      return emphasis('strong', marker, content, close);
    }
Emphasis "*emphasis*"
  = marker:$("*" !"*") !Whitespace content:(Inline (!"*" @Inline)*)? close:"*"? {
      return emphasis('emphasis', marker, content, close);
    }

// Recovery: a closing bracket that closes nothing.
UnmatchedBracket
  = !InnermostCloser bracket:ClosingBracket {
      report(
        'error',
        'unmatched-bracket',
        `"${bracket}" does not close anything here. Escape it with a backslash to show it.`
      );
      return literal(bracket);
    }
// Recovery: "|" is ordinary text, except inside brackets.
Bar
  = !Suffix "|" {
      if (closer) {
        report(
          'error',
          'bad-suffix',
          'Brackets have at most one "|", followed by an ID, ":category" or "id:category" ' +
          'just before the closing bracket. Names are letters, digits, "-" and "_". ' +
          'Escape "|" to show it.'
        );
      }
      return literal('|');
    }
// Characters that did not turn out to be markup: 2 * 3, ~5, wow!
LoneSymbol = !InnermostCloser symbol:[\\!~*] { return literal(symbol); }

// ─── Scoring rules ──────────────────────────────────────────────────────────

ScoringRules "scoring rules"
  = rules:(
      BlankLine { return null; }
      / !Separator Indent @ScoringLine LineEnd
    )* {
      return rules.filter(Boolean);
    }
ScoringLine = ScoringRule / BadCondition / BadRule
// No condition at all is the fallback. Feedback may itself contain colons.
ScoringRule "condition: feedback"
  = Space* conditions:Conditions? Space* ":" feedback:Feedback {
      return { conditions: conditions ?? [], feedback, source: here() };
    }
Conditions = Condition|1.., Space* "," Space*|
Condition "all, or a comparison such as found>=2"
  = "all" { return { type: 'all' }; }
  / variable:Variable Space* operator:Operator Space* value:$[0-9]+ {
      return { type: 'compare', variable, operator, value: Number(value) };
    }
Variable = "found" / "errors"
Operator = ">=" / "<=" / ">" / "<" / "="
Feedback "feedback" = Space* @$LineText / "" { return ''; }

// Recovery
BadCondition
  = head:$[^:\r\n]* ":" Feedback {
      report(
        'error',
        'bad-condition',
        `Cannot read the condition "${head.trim()}". ` +
        'Use "all", or comparisons such as "found>=2, errors=0".'
      );
      return null;
    }
BadRule
  = LineText {
      report('error', 'bad-rule', 'Expected "condition: feedback" or "id: feedback" on one line.');
      return null;
    }

// ─── Properties by ID ───────────────────────────────────────────────────────

Properties "properties by ID"
  = entries:(
      BlankLine { return null; }
      / !Separator Indent @(FeedbackById / BadRule) LineEnd
    )* {
      return entries.filter(Boolean);
    }
FeedbackById "id & id: feedback"
  = ids:IdReference|1.., "&"| ":" text:Feedback { return { ids, text, source: here() }; }
// Any text: validation.ts reports a name that no key span in the passage has.
IdReference = [^&:\r\n]* { return text().trim(); }

// ─── Lines and characters ───────────────────────────────────────────────────

LineText = ([^\r\n\t\v\f\uFEFF\p{Z}]u / Space+ !(NewLine / EndOfFile))+
BlankLine = Space* NewLine / Space+ EndOfFile
LineEnd = Space* (NewLine / EndOfFile)
Indent = $Blank*
// Blank: what an author indents with. Space: any horizontal whitespace, also
// what text pasted from elsewhere brings (no-break and other Unicode spaces,
// a byte order mark). Whitespace: a Space, or the end of a line or of the file.
Blank = [ \t]
Space "space" = [\t\v\f\uFEFF\p{Z}]u
NewLine "end of line" = "\r\n" / "\n" / "\r"
EndOfFile "end of file" = !.
Whitespace = Space / NewLine / EndOfFile
Offset = "" { return offset(); }
