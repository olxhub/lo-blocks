/*---
description: A passage in which learners select words, sentences or paragraphs, with an optional answer key, scoring rules and per-label feedback
---*/
// packages/shared/components/blocks/language-arts/TextSelection/textSelection.pegjs
//
// The TextSelection source format: up to four sections, each separated by a
// line containing only "---". Only the first two are required.
//
//   Which words name what the learner already knows?         prompt
//   ---
//   # Prior knowledge                                        passage
//   {The} [prior knowledge|prior] of a <<teacher>> matters.
//   ---
//   all: Yes.                                                scoring rules
//   found>0, errors=0: Keep going.
//   : Look again.
//   ---
//   prior: This is what new ideas attach to.                 targeted feedback
//
// The passage is a small Markdown subset plus annotations:
//
//   # Heading    - item    1. item    > quote    *em*  **strong**
//   [required]  {optional}  <<decoy>>  [text|label]   § unit boundary
//   [text](url)  ![alt](url)   backslash escapes any ASCII punctuation, or §
//
// Differences from CommonMark, all because our passages are transcripts and
// article summaries typed one line per turn, field or finding:
//   - A newline inside a block is a visible line break, not a space.
//   - Any line may start a list or quote, without a preceding blank line.
//   - An unindented line after a list item or quote starts a new paragraph.
//   - `•` is a list marker, since text pasted from Word and PDF uses it.
//   - Ordered markers have at most three digits: "1984. It began" is prose.
//
// Errors. Every input parses: mistakes match recovery rules, which report() a
// diagnostic and carry on, so an author sees all of them at once.
//   parse(source, { recover: true })  returns them as `diagnostics`
//   parse(source)                     throws the first error, with its location,
//                                     as the editor and preview tools expect
//
// Rules that report(), or that change `closer` or `block`, must match exactly
// once: never put them in a lookahead, or before something that can fail. So
// closing delimiters are optional, and "[" is one rule for both of its uses.
//
// This file covers syntax. What depends on words, units or other sections
// (nested or empty segments, unknown labels, unreachable rules) is in model.ts.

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
  const CLOSER = { '[': ']', '{': '}', '<<': '>>' };

  function openBracket() {
    const open = { text: text(), source: here(), outer: closer };
    closer = CLOSER[open.text];
    return open;
  }

  function annotation(role, open, content, label, closed) {
    closer = open.outer;
    if (!closed) return unclosedBracket(open, content);
    return { type: 'annotation', role, ...(label && { label }), children: inline(content), source: here() };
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
    scoring:(Separator @ScoringRules)?
    targetedFeedback:(Separator @TargetedFeedback)?
    ExtraSections? {
      if (!passage) {
        report('error', 'no-passage', 'Expected a prompt, a line containing only "---", then the passage.');
      }
      const failure = diagnostics.find(d => d.severity === 'error');
      if (failure && !options.recover) {
        const { source: { start, end }, message } = failure;
        error(message, { source: undefined, start: position(start), end: position(end) });
      }
      return { prompt, passage, scoring: scoring ?? [], targetedFeedback: targetedFeedback ?? [], diagnostics };
    }

Separator "a line containing only ---"
  = Indent "---" &LineEnd

Prompt "prompt"
  = RawLines { return text().trim(); }

ExtraSections
  = Separator ExtraSection (Separator RawLines)*

ExtraSection
  = RawLines {
      report('error', 'extra-section', 'At most four sections: prompt, passage, scoring rules, targeted feedback.');
    }

RawLines
  = (!Separator RawLine)*

RawLine
  = [^\r\n]* NewLine
  / [^\r\n]+

// ─── Passage: blocks ────────────────────────────────────────────────────────

Passage "passage"
  = blocks:(EmptyLine { return null; } / !Separator @Block)* {
      return { blocks: blocks.filter(Boolean), source: here() };
    }

// Blocks are a flat list; nesting shows only as the `indent` of a list item.
Block
  = indent:Indent start:Here
    kind:(Heading / Blockquote / ListItem / Paragraph)
    &{ block = { ...kind, indent: indent.length }; return true; }
    content:Inline+ end:Here LineEnd {
      return {
        ...(kind.type === 'listItem' ? block : kind),
        children: inline(content),
        source: { start, end },
      };
    }

Heading "heading (# to ######)"
  = marks:$"#"|1..6| Blank+ !LineEnd { return { type: 'heading', level: marks.length }; }

Blockquote "quote (>)"
  = QuoteMark !LineEnd { return { type: 'blockquote' }; }

ListItem "list item (-, *, +, • or 1.)"
  = ordinal:ListMarker Blank+ !LineEnd { return { type: 'listItem', ordinal }; }

Paragraph "paragraph"
  = !LineEnd { return { type: 'paragraph' }; }

ListMarker
  = [-*+•] { return null; }
  / digits:$[0-9]|1..3| [.)] { return Number(digits); }

// ">>" closes a decoy.
QuoteMark
  = ">" !">" Blank*

// A bare ">" separates paragraphs of a quote.
EmptyLine
  = BlankLine
  / Indent QuoteMark LineEnd

// A line break inside a block. The next line belongs to the same block if it
// looks like it, which depends on the kind of block.
LineBreak "line break"
  = mark:LineBreakMark next:Inline? { return [mark, next]; }

LineBreakMark
  = Space* NewLine Continuation {
      const { start } = here();
      return { type: 'break', source: { start, end: start + 1 } };
    }

Continuation
  = &{ return block.type === 'blockquote'; } Indent QuoteMark !LineEnd
  / &{ return block.type === 'paragraph'; } Indent !BlockStart
  / indent:Indent &{ return block.type === 'listItem' && indent.length > block.indent; } !BlockStart

BlockStart
  = LineEnd / Separator / Heading / QuoteMark / ListItem

// ─── Passage: text inside a block ───────────────────────────────────────────

Inline
  = PlainText
  / Spaces
  / LineBreak
  / Escape
  / BoundaryMark
  / Image
  / RequiredOrLink
  / Optional
  / Decoy
  / Strong
  / Emphasis
  / UnmatchedBracket
  / Bar
  / LoneSymbol

PlainText "text"
  = [^\r\n\t\v\f\uFEFF\p{Z}\\§\[\]{}<>|*_!]u+ { return literal(text()); }

// Whatever follows a space or line break is matched here, before an enclosing
// emphasis can look for its end: "*" after a space opens and never closes.
Spaces
  = space:SpaceText next:Inline? { return [space, next]; }

SpaceText
  = Space+ !(NewLine / EndOfFile) { return literal(text()); }

Escape "backslash escape"
  = "\\" character:[!-/:-@\[-`{-~§] { return literal(character); }

BoundaryMark "unit boundary (§)"
  = "§" { return { type: 'mark', source: here() }; }

Image "image: ![alt](url)"
  = "![" alt:$[^\]\r\n]* "](" src:Url ")" { return { type: 'image', alt, src, source: here() }; }

// [required]  [required|label]  [link text](url)
//
// One rule, because whether "[" opens a segment or a link is known only at the
// other end, and by then the text between has been parsed.
RequiredOrLink "[required] or [link](url)"
  = open:OpenSquare content:Inline* label:Label? close:CloseSquare? {
      if (!close?.link) return annotation('required', open, content, label, close);
      closer = open.outer;
      const { href, end } = close.link;
      if (!href || label) {
        report('error', 'bad-link', 'Text of the form [..](..) is a link, and this is not a valid one. To mark a required phrase before a parenthesis, write "\\(".', { start: open.source.start, end });
      }
      return { type: 'link', href, children: inline(content), source: here() };
    }

OpenSquare
  = "[" { return openBracket(); }

CloseSquare
  = "]" link:LinkTarget? { return { link }; }

LinkTarget
  = start:Here "(" href:Url ")" { return { href, end: start + 1 }; }
  / start:Here &"(" { return { href: '', end: start + 1 }; }

// No spaces or parentheses in URLs (percent-encode them), so that a required
// phrase followed by a parenthetical is reported instead of becoming a link.
Url "URL without spaces or parentheses"
  = $[^\r\n\t\v\f\uFEFF\p{Z}()]u+

// {optional}  {optional|label}
Optional "{optional}"
  = open:OpenCurly content:Inline* label:Label? close:"}"? {
      return annotation('optional', open, content, label, close);
    }

OpenCurly
  = "{" { return openBracket(); }

// <<decoy>>  <<decoy|label>>
Decoy "<<decoy>>"
  = open:OpenAngle content:Inline* label:Label? close:">>"? {
      return annotation('decoy', open, content, label, close);
    }

OpenAngle
  = "<<" { return openBracket(); }

Label "|label"
  = "|" Blank* @LabelName Blank* &InnermostCloser

LabelName "label of letters, digits, - or _"
  = $[\p{L}\p{M}\p{N}_-]u+

ClosingBracket
  = "]" / "}" / ">>"

InnermostCloser
  = bracket:ClosingBracket &{ return bracket === closer; }

// Emphasis opens before, and closes after, something other than a space.
// Underscores inside words (snake_case, URLs) are never emphasis.
Strong "**strong**"
  = marker:"**" !Whitespace content:(Inline (!"**" @Inline)*)? close:"**"? {
      return emphasis('strong', marker, content, close);
    }
  / NotAfterWord marker:"__" !Whitespace content:(Inline (!StrongEnd @Inline)*)? close:StrongEnd? {
      return emphasis('strong', marker, content, close);
    }

Emphasis "*emphasis*"
  = marker:$("*" !"*") !Whitespace content:(Inline (!"*" @Inline)*)? close:"*"? {
      return emphasis('emphasis', marker, content, close);
    }
  / NotAfterWord marker:$("_" !"_") !Whitespace content:(Inline (!EmphasisEnd @Inline)*)? close:EmphasisEnd? {
      return emphasis('emphasis', marker, content, close);
    }

StrongEnd
  = "__" !WordCharacter

EmphasisEnd
  = "_" !WordCharacter

NotAfterWord
  = &{ return !/[\p{L}\p{M}\p{N}]$/u.test(input.slice(Math.max(0, offset() - 2), offset())); }

// Recovery: a closing bracket that closes nothing.
UnmatchedBracket
  = !InnermostCloser bracket:ClosingBracket {
      report('error', 'unmatched-bracket', `"${bracket}" does not close anything here. Escape it with a backslash to show it.`);
      return literal(bracket);
    }

// Recovery: "|" is ordinary text, except inside brackets, where it must be a label.
Bar
  = !Label "|" {
      if (closer) {
        report('error', 'bad-label', 'A label is one word of letters, digits, "-" or "_" just before the closing bracket. Escape "|" to show it.');
      }
      return literal('|');
    }

// Characters that did not turn out to be markup: 2 * 3, a < b, wow!
LoneSymbol
  = !InnermostCloser symbol:[\\!<>*_] { return literal(symbol); }

// ─── Scoring rules ──────────────────────────────────────────────────────────

// One rule a line, "conditions: feedback"; the first that holds is used.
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
  / variable:Variable? Space* operator:Operator Space* value:$[0-9]+ {
      return { type: 'compare', variable: variable ?? 'found', operator, value: Number(value) };
    }

Variable
  = "found" / "errors" / "incorrect"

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
      report('error', 'bad-rule', 'Expected "condition: feedback" or "label: feedback" on one line.');
      return null;
    }

// ─── Targeted feedback ──────────────────────────────────────────────────────

// One a line, "label: feedback" or "label & label: feedback".
TargetedFeedback "targeted feedback"
  = entries:(BlankLine { return null; } / !Separator Indent @(LabelFeedback / BadRule) LineEnd)* {
      return entries.filter(Boolean);
    }

LabelFeedback "label & label: feedback"
  = labels:LabelReference|1.., "&"| ":" feedback:Feedback {
      return { labels, feedback, source: here() };
    }

// Any text: model.ts reports a name that labels nothing in the passage.
LabelReference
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

WordCharacter
  = [\p{L}\p{M}\p{N}]u

Here
  = "" { return offset(); }
