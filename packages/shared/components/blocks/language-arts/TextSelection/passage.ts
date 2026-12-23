// packages/shared/components/blocks/language-arts/TextSelection/passage.ts
//
// Passage source -> document tree. A small Markdown subset plus TextSelection
// annotations. Hand-written rather than a library because token indices stored
// in learner state depend on the result.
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

import type { Block, BlockKind, InlineNode, Report, SegmentRole, Span } from './types';

/** Replaced by project(). */
const unplaced = (): Span => ({ start: 0, end: 0 });

/** Lines of source[span], without terminators or outer whitespace. */
export function* linesOf(source: string, span: Span): Generator<Span & { indent: number }> {
  const line = /([ \t]*)([^\r\n]*)(\r\n?|\n|$)/y;
  const text = source.slice(0, span.end);
  let at = span.start;
  while (at < span.end) {
    line.lastIndex = at;
    const [whole, indent, content] = line.exec(text)!;
    const start = at + indent.length;
    yield { start, end: start + content.trimEnd().length, indent: indent.length };
    at += whole.length;
  }
}

export function parsePassage(source: string, passage: Span, report: Report): Block[] {
  const blocks: Block[] = [];
  let open = null as { block: Block; lines: Span[] } | null;

  const close = () => {
    if (!open) return;
    const { block, lines } = open;
    block.source.end = lines[lines.length - 1].end;
    block.children = parseInline(source, lines, report);
    blocks.push(block);
    open = null;
  };
  const start = (line: Span, contentAt: number, kind: BlockKind) => {
    close();
    open = {
      block: { ...kind, source: { start: line.start, end: line.end }, display: unplaced(), children: [] },
      lines: [{ start: line.start + contentAt, end: line.end }],
    };
  };

  for (const line of linesOf(source, passage)) {
    const content = source.slice(line.start, line.end);
    const current = open;
    let match: RegExpMatchArray | null;

    if (!content) {
      close();
    } else if ((match = content.match(/^(#{1,6})[ \t]+/))) {
      start(line, match[0].length, { type: 'heading', level: match[1].length });
      close();
    } else if ((match = content.match(/^>(?!>)[ \t]*/))) {
      if (match[0].length === content.length) close();
      else if (current?.block.type === 'blockquote') current.lines.push({ start: line.start + match[0].length, end: line.end });
      else start(line, match[0].length, { type: 'blockquote' });
    } else if ((match = content.match(/^(?:[-*+•]|(\d{1,3})[.)])[ \t]+/))) {
      start(line, match[0].length, {
        type: 'listItem',
        indent: line.indent,
        ordinal: match[1] ? Number(match[1]) : null,
      });
    } else if (
      current?.block.type === 'paragraph'
      || (current?.block.type === 'listItem' && line.indent > current.block.indent)
    ) {
      current.lines.push(line);
    } else {
      start(line, 0, { type: 'paragraph' });
    }
  }
  close();
  return blocks;
}

// --- Inline ---

const BRACKETS: { open: string; close: string; role: SegmentRole }[] = [
  { open: '[', close: ']', role: 'required' },
  { open: '{', close: '}', role: 'optional' },
  { open: '<<', close: '>>', role: 'decoy' },
];

interface Frame {
  open: string;
  /** Absent for emphasis and the root. */
  bracket?: typeof BRACKETS[number];
  start: number;
  children: InlineNode[];
  label?: string;
}

const ESCAPABLE = /[!-/:-@[-`{-~§]/;
const WORD_CHAR = /[\p{L}\p{M}\p{N}]/u;
const LABEL = /\|[ \t]*([\p{L}\p{M}\p{N}_-]+)[ \t]*(?=\]|\}|>>)/uy;
// No spaces or parentheses in URLs (percent-encode them), so that a required
// phrase followed by a parenthetical is reported instead of becoming a link.
const LINK_TARGET = /\(([^\s()]+)\)/y;
const IMAGE = /!\[([^\]\n]*)\]\(([^\s()]+)\)/y;

/**
 * One pass with a stack of open delimiters; no backtracking. A bracket that
 * does not balance is an error since the answer key would be wrong. Unbalanced
 * emphasis stays literal, as in Markdown, with a warning.
 */
function parseInline(source: string, lines: Span[], report: Report): InlineNode[] {
  // Scan the block's lines as one string, without any quote markers between
  // them; `at` maps back to source offsets.
  let s = '';
  const at: number[] = [];
  lines.forEach((line, n) => {
    if (n > 0) { s += '\n'; at.push(lines[n - 1].end); }
    s += source.slice(line.start, line.end);
    for (let i = line.start; i < line.end; i++) at.push(i);
  });
  const span = (from: number, to: number): Span => ({ start: at[from], end: at[to - 1] + 1 });
  const matchAt = (pattern: RegExp, i: number) => {
    pattern.lastIndex = i;
    return pattern.exec(s);
  };

  const frames: Frame[] = [{ open: '', start: 0, children: [] }];
  const top = () => frames[frames.length - 1];
  const push = (node: InlineNode) => top().children.push(node);
  const text = (value: string, from: number, to: number) => {
    const last = top().children[top().children.length - 1];
    if (last?.type === 'text') {
      last.value += value;
      last.source.end = at[to - 1] + 1;
    } else {
      push({ type: 'text', value, source: span(from, to), display: unplaced() });
    }
  };

  /** Turn the innermost open delimiter back into literal text. */
  const unwrap = () => {
    const frame = frames.pop()!;
    const where = span(frame.start, frame.start + frame.open.length);
    if (frame.bracket) {
      report('error', 'unclosed-bracket', `"${frame.open}" has no matching "${frame.bracket.close}" in the same block. Close it, or escape it with a backslash.`, where);
    } else {
      report('warning', 'unclosed-emphasis', `"${frame.open}" is shown literally because it is never closed. Escape it if that is intended.`, where);
    }
    text(frame.open, frame.start, frame.start + frame.open.length);
    top().children.push(...frame.children);
  };

  /** Returns the index after the closing bracket and any link target. */
  const closeBracket = (close: string, i: number): number => {
    const end = i + close.length;
    const target = frames.filter(f => f.bracket).pop();
    if (target?.bracket?.close !== close) {
      report('error', 'unmatched-bracket', `"${close}" does not close anything here. Escape it with a backslash to show it.`, span(i, end));
      text(close, i, end);
      return end;
    }
    while (top() !== target) unwrap();
    frames.pop();
    const { children, label } = target;

    if (close === ']' && s[end] === '(') {
      const link = matchAt(LINK_TARGET, end);
      if (!link || label) {
        report('error', 'bad-link', 'Text of the form [..](..) is a link, and this is not a valid one. To mark a required phrase before a parenthesis, write "\\(".', span(target.start, end + 1));
      }
      const linkEnd = link ? LINK_TARGET.lastIndex : end;
      push({ type: 'link', href: link?.[1] ?? '', children, source: span(target.start, linkEnd), display: unplaced() });
      return linkEnd;
    }
    push({
      type: 'annotation',
      role: target.bracket.role,
      ...(label && { label }),
      children,
      source: span(target.start, end),
      display: unplaced(),
    });
    return end;
  };

  /** Returns the index after the delimiter, or `i` if it is ordinary text. */
  const emphasis = (c: string, i: number): number => {
    const { open, start, bracket, children } = top();
    // Underscores inside words (snake_case, URLs) are never emphasis.
    const inWord = (j: number) => c === '_' && WORD_CHAR.test(s[j] ?? '');
    const blank = (j: number) => /^\s?$/.test(s[j] ?? '');

    if (open && !bracket && s.startsWith(open, i) && children.length && !blank(i - 1) && !inWord(i + open.length)) {
      const end = i + open.length;
      frames.pop();
      push({ type: open.length === 2 ? 'strong' : 'emphasis', children, source: span(start, end), display: unplaced() });
      return end;
    }
    const marker = s.startsWith(c + c, i) ? c + c : c;
    if (blank(i + marker.length) || inWord(i - 1)) return i;
    frames.push({ open: marker, start: i, children: [] });
    return i + marker.length;
  };

  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === '\\' && ESCAPABLE.test(s[i + 1] ?? '')) {
      text(s[i + 1], i, i + 2);
      i += 2;
      continue;
    }
    if (c === '\n' || c === '§') {
      push({ type: c === '§' ? 'mark' : 'break', source: span(i, i + 1), display: unplaced() });
      i++;
      continue;
    }
    const image = matchAt(IMAGE, i);
    if (image) {
      push({ type: 'image', alt: image[1], src: image[2], source: span(i, IMAGE.lastIndex), display: unplaced() });
      i = IMAGE.lastIndex;
      continue;
    }
    const opening = BRACKETS.find(b => s.startsWith(b.open, i));
    if (opening) {
      frames.push({ open: opening.open, bracket: opening, start: i, children: [] });
      i += opening.open.length;
      continue;
    }
    const closing = BRACKETS.find(b => s.startsWith(b.close, i));
    if (closing) {
      i = closeBracket(closing.close, i);
      continue;
    }
    const labelled = c === '|' && frames.filter(f => f.bracket).pop();
    if (labelled) {
      const label = matchAt(LABEL, i);
      if (label) {
        labelled.label = label[1];
        i = LABEL.lastIndex;
        continue;
      }
      report('error', 'bad-label', 'A label is one word of letters, digits, "-" or "_" just before the closing bracket. Escape "|" to show it.', span(i, i + 1));
    }
    if (c === '*' || c === '_') {
      const next = emphasis(c, i);
      if (next > i) {
        i = next;
        continue;
      }
    }
    text(c, i, i + 1);
    i++;
  }
  while (frames.length > 1) unwrap();
  return frames[0].children;
}
