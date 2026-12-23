/*---
description: A passage in which learners select words, phrases, sentences or paragraphs, with an optional answer key, scoring rules and feedback
---*/
// packages/shared/components/blocks/language-arts/TextSelection/textSelection.pegjs
//
// The TextSelection source format: syntax only. What depends on words, choices
// or other sections (empty runs, unknown IDs, unreachable rules) is in passage.ts.
//
// Up to four sections, separated by lines of only "---"; the first two are required.
//
//   Which words name what the learner already knows?         prompt (Markdown)
//   ---
//   # Prior knowledge                                        passage
//   {The} [prior knowledge|prior] of a ~~teacher~~ matters.
//   ---
//   all: Yes.                                                scoring rules
//   found>0, errors=0: Keep going.
//   : Look again.
//   ---
//   prior: This is what new ideas attach to.                 properties by ID
//
// Passage    # Heading   - item   1. item   > quote   *em*   **strong**
//            [text](url)   ![alt](url)   \ before punctuation or § makes it literal
// Key        [required]   {optional}: no credit, no penalty   ~~decoy~~: tempting
//            and wrong. Plain text is wrong if selected. Brackets do not nest,
//            and close in the block they open in.
// Suffix     [asks|verb]   [The sky is blue.|:claim]   [The sky is blue.|c1:claim]
//            an ID, a category or both, after one bar; \| is a literal bar.
// Cuts       I § went § [to school|:pp]    § ends a stretch for pick="between-cuts",
//            and is not displayed. Line ends are cuts too.
// Links      "(" right after "]" always makes a link: write [text] (aside) or
//            [text]\(aside) for a required run, [[text](url)] for a required link.
// Rules      "condition: feedback"; the first that holds is used. A condition is
//            "all" (every required run, no errors), comparisons of `found` and
//            `errors` ("found>=2, errors=0"), or nothing (the fallback).
// Properties "id: feedback"; "a & b: feedback" applies when either is touched.
//            TODO(later): more properties than feedback, hence the name.
//
// Unlike CommonMark, because passages are transcripts and summaries typed one
// line per turn or finding: a newline in a block is a visible line break; any
// line may start a list or quote, and an unindented line ends one; `*`, `+`
// and `•` also mark list items; ordered markers have at most three digits
// ("1984. It began" is prose). There is no strikethrough.
//
// For maintainers. Every input parses: mistakes match recovery rules, which
// report() a diagnostic and carry on. parse(source, { recover: true }) returns
// them as `diagnostics`; parse(source) throws the first error, as the editor
// and preview tools expect. A rule that reports, or that changes `closer` or
// `block`, must match exactly once: never in a lookahead, nor before something
// that can fail. Hence closing delimiters are optional, and "[" is one rule
// for both of its uses.

{
  const diagnostics = [];
  function report(severity, code, message, source = here()) {
    diagnostics.push({ severity, code, message, source });
  }

  // Context that a PEG cannot express.
  let block = null;   // the open block; decides which next lines continue it
  let closer = null;  // what closes the innermost open bracket

  function here() {
    const { start, end } = range();
    return { start, end };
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
    for (const node of [content].flat(Infinity)) {
      const last = nodes[nodes.length - 1];
      if (!node) continue;
      if (node.type === 'text' && last?.type === 'text') {
        last.value += node.value;
        last.source = { start: last.source.start, end: node.source.end };
      } else {
        nodes.push(node);
      }
    }
    return nodes;
  }

  // Peggy counts braces inside strings too, so keep them paired in actions.
  const CLOSER = { '[': ']', '{': '}', '~~': '~~' };

  function openBracket() {
    const open = { text: text(), source: here(), outer: closer };
    closer = CLOSER[open.text];
    return open;
  }

  /** A key node, or what was typed if the bracket is not closed. */
  function keyNode(role, open, content, suffix, closed) {
    closer = open.outer;
    if (!closed) return unclosedBracket(open, content);
    const children = inline(content);
    for (const { source } of keyNodesIn(children)) {
      report('error', 'nested-brackets', 'Key brackets cannot be nested. Mark adjacent parts separately: {the} [dog].', source);
    }
    return { type: 'key', role, ...suffix, children, source: here() };
  }

  /** The outermost ones only: each reports what is directly inside it. */
  function keyNodesIn(nodes) {
    return nodes.flatMap(node => (node.type === 'key' ? [node] : keyNodesIn(node.children ?? [])));
  }

  function unclosedBracket({ text: opener, source }, content) {
    report('error', 'unclosed-bracket', `"${opener}" has no matching "${CLOSER[opener]}" in the same block. Close it, or escape it with a backslash.`, source);
    return [literal(opener, source), content];
  }

  function emphasis(type, marker, content, closed) {
    if (closed) return { type, children: inline(content), source: here() };
    const { start } = here();
    const source = { start, end: start + marker.length };
    report('warning', 'unclosed-emphasis', `"${marker}" is shown literally because it is never closed. Escape it if that is intended.`, source);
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
        report('error', 'no-passage', 'Expected a prompt, a line containing only "---", then the passage.');
      }
      const failure = diagnostics.find(d => d.severity === 'error');
      if (failure && !options.recover) {
        const { source: { start, end }, message } = failure;
        // In a Peggy location, `source` names the file. It is not known here.
        error(message, { source: undefined, start: position(start), end: position(end) });
      }
      return { tree: { prompt, passage, rules: rules ?? [], feedback: feedback ?? [] }, diagnostics };
    }

Separator "a line containing only ---"
  = Indent "---" &LineEnd

Prompt "prompt"
  = RawLines { return text().trim(); }

ExtraSections
  = Separator ExtraSection (Separator RawLines)*

ExtraSection
  = RawLines {
      report('error', 'extra-section', 'At most four sections: prompt, passage, scoring rules, properties by ID.');
    }

RawLines
  = (!Separator RawLine)*

RawLine
  = [^\r\n]* NewLine
  / [^\r\n]+

// ─── Passage: blocks ────────────────────────────────────────────────────────

Passage "passage"
  = lines:(EmptyLine { return null; } / !Separator @Block)* {
      const blocks = lines.filter(Boolean);
      const { start, end } = here();
      return { blocks, source: { start: blocks[0]?.source.start ?? start, end } };
    }

// A flat list: nesting shows only as the `indent` of a list item. The
// predicate sets `block` for Continuation.
Block
  = indent:Indent start:Offset
    kind:(Heading / Blockquote / ListItem / Paragraph)
    &{ block = { ...kind, indent: indent.length }; return true; }
    content:Inline+ end:Offset LineEnd {
      return {
        ...(kind.type === 'listItem' ? block : kind),
        children: inline(content),
        source: { start, end },
      };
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

QuoteMarker
  = ">" Blank*

// A bare ">" separates paragraphs of a quote.
EmptyLine
  = BlankLine
  / Indent QuoteMarker LineEnd

// The next line belongs to the same block if it looks like it, by the kind of block.
LineBreak "line break"
  = br:BreakNode next:Inline? { return [br, next]; }

BreakNode
  = Space* NewLine Continuation {
      const { start } = here();
      return { type: 'break', source: { start, end: start + 1 } };
    }

Continuation
  = &{ return block.type === 'blockquote'; } Indent QuoteMarker !LineEnd
  / &{ return block.type === 'paragraph'; } Indent !BlockStart
  / indent:Indent &{ return block.type === 'listItem' && indent.length > block.indent; } !BlockStart

BlockStart
  = LineEnd / Separator / Heading / QuoteMarker / ListItem

// ─── Passage: text inside a block ───────────────────────────────────────────

Inline
  = PlainText
  / Spaces
  / LineBreak
  / Escape
  / Cut
  / Image
  / RequiredOrLink
  / Optional
  / Decoy
  / Strong
  / Emphasis
  / OldDecoy
  / UnmatchedBracket
  / Bar
  / LoneSymbol

PlainText "text"
  = [^\r\n\t\v\f\uFEFF\p{Z}\\§\[\]{}~|*!<]u+ { return literal(text()); }

// A space or line break takes what follows into its own match, so that a "*"
// after a space can open emphasis but never closes it.
Spaces
  = space:SpaceText next:Inline? { return [space, next]; }

SpaceText
  = Space+ !(NewLine / EndOfFile) { return literal(text()); }

Escape "backslash escape"
  = character:EscapedCharacter { return literal(character); }

EscapedCharacter
  = "\\" @[!-/:-@\[-`{-~§]

Cut "cut (§)"
  = "§" { return { type: 'cut', source: here() }; }

Image "image: ![alt](url)"
  = "![" alt:(EscapedCharacter / [^\]\r\n])* "](" src:Url ")" {
      return { type: 'image', alt: alt.join(''), src, source: here() };
    }

// One rule: whether "[" opens a key run or a link is known only at the other end.
RequiredOrLink "[required] or [link](url)"
  = open:OpenSquare content:Inline* suffix:Suffix? close:CloseSquare? {
      if (!close?.link) return keyNode('required', open, content, suffix, close);
      closer = open.outer;
      const { href, end } = close.link;
      if (!href || suffix) {
        report('error', 'bad-link', 'Text of the form [..](..) is a link, and this is not a valid one. To mark a required phrase before a parenthesis, write "\\(".', { start: open.source.start, end });
      }
      return { type: 'link', href, children: inline(content), source: here() };
    }

OpenSquare
  = "[" { return openBracket(); }

CloseSquare
  = "]" link:LinkTarget? { return { link }; }

LinkTarget
  = start:Offset "(" href:Url ")" { return { href, end: start + 1 }; }
  / start:Offset &"(" { return { href: '', end: start + 1 }; }

// No spaces or parentheses in URLs (percent-encode them), so that a required
// phrase followed by a parenthetical is reported instead of becoming a link.
Url "URL without spaces or parentheses"
  = $[^\r\n\t\v\f\uFEFF\p{Z}()]u+

Optional "{optional}"
  = open:OpenCurly content:Inline* suffix:Suffix? close:"}"? {
      return keyNode('optional', open, content, suffix, close);
    }

OpenCurly
  = "{" { return openBracket(); }

Decoy "~~decoy~~"
  = open:OpenTildes content:Inline* suffix:Suffix? close:"~~"? {
      return keyNode('decoy', open, content, suffix, close);
    }

// The one delimiter that opens and closes alike.
OpenTildes
  = &{ return closer !== '~~'; } "~~" { return openBracket(); }

Suffix "|id, |:category or |id:category"
  = "|" Blank* @SuffixNames Blank* &InnermostCloser

SuffixNames
  = id:Name category:(":" @Name)? { return { id, ...(category && { category }) }; }
  / ":" category:Name { return { category }; }

Name "name of letters, digits, - or _"
  = $[\p{L}\p{M}\p{N}_-]u+

ClosingBracket
  = "]" / "}" / "~~"

InnermostCloser
  = bracket:ClosingBracket &{ return bracket === closer; }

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

// Recovery: the notation of an earlier format, which would otherwise silently
// lose its role. Delete once course content has been migrated.
OldDecoy
  = marker:"<<" &((NewLine !LineEnd / [^<>\r\n])+ ">>") {
      report('error', 'old-decoy', 'Decoys are no longer written <<decoy>>. Write ~~decoy~~, or "\\<<" to show the text as it is.');
      return literal(marker);
    }

// Recovery: a closing bracket that closes nothing.
UnmatchedBracket
  = !InnermostCloser bracket:ClosingBracket {
      report('error', 'unmatched-bracket', `"${bracket}" does not close anything here. Escape it with a backslash to show it.`);
      return literal(bracket);
    }

// Recovery: "|" is ordinary text, except inside brackets.
Bar
  = !Suffix "|" {
      if (closer) {
        report('error', 'bad-suffix', 'Brackets have at most one "|", followed by an ID, ":category" or "id:category" just before the closing bracket. Names are letters, digits, "-" and "_". Escape "|" to show it.');
      }
      return literal('|');
    }

// Characters that did not turn out to be markup: 2 * 3, ~5, wow!
LoneSymbol
  = !InnermostCloser symbol:[\\!~*<] { return literal(symbol); }

// ─── Scoring rules ──────────────────────────────────────────────────────────

ScoringRules "scoring rules"
  = rules:(BlankLine { return null; } / !Separator Indent @ScoringLine LineEnd)* {
      return rules.filter(Boolean);
    }

ScoringLine
  = ScoringRule / BadCondition / BadRule

// No condition at all is the fallback. Feedback may itself contain colons.
ScoringRule "condition: feedback"
  = Space* conditions:Conditions? Space* ":" feedback:Feedback {
      return { conditions: conditions ?? [], feedback, source: here() };
    }

Conditions
  = Condition|1.., Space* "," Space*|

Condition "all, or a comparison such as found>=2"
  = "all" { return { type: 'all' }; }
  / variable:Variable Space* operator:Operator Space* value:$[0-9]+ {
      return { type: 'compare', variable, operator, value: Number(value) };
    }

Variable
  = "found" / "errors"

Operator
  = ">=" / "<=" / ">" / "<" / "="

Feedback "feedback"
  = Space* @$LineText
  / "" { return ''; }

// Recovery
BadCondition
  = head:$[^:\r\n]* ":" Feedback {
      report('error', 'bad-condition', `Cannot read the condition "${head.trim()}". Use "all", or comparisons such as "found>=2, errors=0".`);
      return null;
    }

BadRule
  = LineText {
      report('error', 'bad-rule', 'Expected "condition: feedback" or "id: feedback" on one line.');
      return null;
    }

// ─── Properties by ID ───────────────────────────────────────────────────────

Properties "properties by ID"
  = entries:(BlankLine { return null; } / !Separator Indent @(FeedbackById / BadRule) LineEnd)* {
      return entries.filter(Boolean);
    }

FeedbackById "id & id: feedback"
  = ids:IdReference|1.., "&"| ":" text:Feedback {
      return { ids, text, source: here() };
    }

// Any text: passage.ts reports a name that no run in the passage has.
IdReference
  = [^&:\r\n]* { return text().trim(); }

// ─── Lines and characters ───────────────────────────────────────────────────

LineText
  = ([^\r\n\t\v\f\uFEFF\p{Z}]u / Space+ !(NewLine / EndOfFile))+

BlankLine
  = Space* NewLine
  / Space+ EndOfFile

LineEnd
  = Space* (NewLine / EndOfFile)

Indent
  = $Blank*

// Blank: what an author indents with. Space: any horizontal whitespace, also
// what text pasted from elsewhere brings (no-break and other Unicode spaces,
// a byte order mark). Whitespace: a Space, or the end of a line or of the file.
Blank
  = [ \t]

Space "space"
  = [\t\v\f\uFEFF\p{Z}]u

NewLine "end of line"
  = "\r\n" / "\n" / "\r"

EndOfFile "end of file"
  = !.

Whitespace
  = Space / NewLine / EndOfFile

Offset
  = "" { return offset(); }
