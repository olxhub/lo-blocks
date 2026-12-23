// packages/shared/components/blocks/language-arts/TextSelection/_Passage.tsx
//
// Passage tree -> HTML elements. Knows nothing of selection: the caller
// supplies the element for each part of the text.

import React, { Fragment, useMemo, type ReactNode } from 'react';
import { resolveContentPath } from '@/lib/content/contentPaths';
import type { Block, InlineNode, Passage as PassageModel, Span } from './types';

/** One of the spans asked for, or the text between two (`index: null`). */
export interface Part extends Span {
  index: number | null;
  content: ReactNode;
  hasLink: boolean;
}

interface PassageProps {
  passage: PassageModel;
  /** Disjoint, ascending, each within a block. */
  spans: Span[];
  renderPart: (part: Part) => ReactNode;
}

// "#" is <h3>: a passage is embedded in a page (h1) with activity titles (h2).
const HEADINGS = ['h3', 'h4', 'h5', 'h6'] as const;

export function Passage({ passage, spans, renderPart }: PassageProps) {
  // Kept, so that a memoized part gets the same content at each render.
  const parts = useMemo(
    () => new Map(passage.blocks.map(block => [block, partsOf(passage.text, block, spans)])),
    [passage, spans]);
  const contentOf = (block: Block) => parts.get(block)!.map((part, i) => <Fragment key={i}>{renderPart(part)}</Fragment>);

  const elements: ReactNode[] = [];
  for (let i = 0; i < passage.blocks.length; i++) {
    const block = passage.blocks[i];
    // dir="auto" on each block: a passage may mix scripts.
    if (block.type === 'listItem') {
      const items: ListItem[] = [];
      for (let next: Block = block; next?.type === 'listItem'; next = passage.blocks[++i]) items.push(next);
      i--;
      elements.push(<Fragment key={i}>{renderLists(items, contentOf)}</Fragment>);
    } else if (block.type === 'heading') {
      const Heading = HEADINGS[Math.min(block.level, HEADINGS.length) - 1];
      elements.push(<Heading key={i} dir="auto">{contentOf(block)}</Heading>);
    } else if (block.type === 'blockquote') {
      elements.push(<blockquote key={i} dir="auto"><p>{contentOf(block)}</p></blockquote>);
    } else {
      elements.push(<p key={i} dir="auto">{contentOf(block)}</p>);
    }
  }
  return <>{elements}</>;
}

type ListItem = Extract<Block, { type: 'listItem' }>;

/** Consecutive items -> lists; a more indented item goes inside the item above it. */
function renderLists(items: ListItem[], contentOf: (block: Block) => ReactNode): ReactNode[] {
  const lists: ReactNode[] = [];
  let i = 0;
  while (i < items.length) {
    const { ordinal } = items[i];
    const entries: ReactNode[] = [];
    while (i < items.length && (items[i].ordinal === null) === (ordinal === null)) {
      const item = items[i++];
      const nested: ListItem[] = [];
      while (i < items.length && items[i].indent > item.indent) nested.push(items[i++]);
      entries.push(<li key={entries.length}>{contentOf(item)}{renderLists(nested, contentOf)}</li>);
    }
    // dir on the list, not the item, so that markers are on the correct side.
    lists.push(ordinal === null
      ? <ul key={lists.length} dir="auto">{entries}</ul>
      : <ol key={lists.length} dir="auto" start={ordinal}>{entries}</ol>);
  }
  return lists;
}

/** The spans in a block and the gaps around them. A gap may be empty of text but hold an image. */
function partsOf(text: string, { display, children }: Block, spans: Span[]): Part[] {
  const parts: Part[] = [];
  const add = (start: number, end: number, index: number | null) => {
    const content = clip(children, { start, end, index }, text);
    if (content) parts.push({ start, end, index, content, hasLink: hasLink(children, { start, end }) });
  };
  let at = display.start;
  spans.forEach(({ start, end }, index) => {
    if (start < display.start || end > display.end) return;
    add(at, start, null);
    add(start, end, index);
    at = end;
  });
  add(at, display.end, null);
  return parts;
}

const overlaps = (a: Span, b: Span) => a.start < b.end && b.start < a.end;

const hasLink = (nodes: InlineNode[], span: Span): boolean => nodes.some(node =>
  'children' in node && overlaps(node.display, span)
    && ((node.type === 'link' && isSafe(node.href)) || hasLink(node.children, span)));

/** Relative links are safe. Parsed as a browser does, which ignores tabs in "java\tscript:". */
function isSafe(href: string): boolean {
  try {
    return ['http:', 'https:', 'mailto:'].includes(new URL(href, 'https://relative.invalid').protocol);
  } catch {
    return false;
  }
}

/**
 * What of `nodes` is within `part`, or null if there is none. Emphasis or a
 * link that crosses an edge becomes two elements, so that a part is always one.
 */
function clip(nodes: InlineNode[], part: Span & { index: number | null }, text: string): ReactNode[] | null {
  const clipped = nodes.map((node, i) => {
    if ('children' in node) {
      const content = clip(node.children, part, text);
      if (!content) return null;
      switch (node.type) {
        case 'emphasis': return <em key={i}>{content}</em>;
        case 'strong': return <strong key={i}>{content}</strong>;
        case 'link': return <Fragment key={i}>{linkTo(node, part, text, content)}</Fragment>;
        case 'key': return <Fragment key={i}>{content}</Fragment>;
      }
    }
    const { start, end } = node.display;
    const within = start < end
      ? overlaps(node.display, part)
      // Something with no text, at the edge of a span, belongs to the gap.
      : part.index === null
        ? part.start <= start && start <= part.end
        : part.start < start && start < part.end;
    if (!within) return null;
    switch (node.type) {
      case 'text': return text.slice(Math.max(start, part.start), Math.min(end, part.end)) || null;
      case 'break': return <br key={i} />;
      case 'cut': return null;
      // OPEN: paths resolve as in <Image>, except that they are not yet made
      // relative to the authoring file. An image is never selectable itself.
      case 'image': return <img key={i} src={resolveContentPath(node.src)!} alt={node.alt} draggable={false} />;
    }
  });
  return clipped.some(content => content !== null) ? clipped : null;
}

/** The part of a link within `part`. A link over several words is several elements, but one tab stop. */
function linkTo({ href, display }: Extract<InlineNode, { type: 'link' }>, part: Span, text: string, content: ReactNode) {
  if (!isSafe(href)) return content;
  const start = Math.max(display.start, part.start);
  const visible = text.slice(start, Math.min(display.end, part.end));
  const hasWords = /[\p{L}\p{N}]/u;
  // The space between two words of a link would be a link without a name.
  if (visible && !hasWords.test(visible)) return content;
  const isFirst = !hasWords.test(text.slice(display.start, start));
  return <a href={href} tabIndex={isFirst ? undefined : -1}>{content}</a>;
}
