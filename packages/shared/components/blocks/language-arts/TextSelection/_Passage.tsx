// packages/shared/components/blocks/language-arts/TextSelection/_Passage.tsx
//
// Passage tree -> HTML elements. Knows nothing of selection: the caller
// supplies what goes in each block.

import React, { Fragment, type ReactNode } from 'react';
import { resolveContentPath } from '@/lib/content/contentPaths';
import type { Block, InlineNode, Passage as PassageModel, Span } from './types';

export type Link = Extract<InlineNode, { type: 'link' }>;

interface PassageProps {
  passage: PassageModel;
  contentOf: (block: Block) => ReactNode;
}

// "#" is <h3>: a passage is embedded in a page (h1) with activity titles (h2).
const HEADINGS = ['h3', 'h4', 'h5', 'h6'] as const;

export function Passage({ passage, contentOf }: PassageProps) {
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

/** Relative links are safe. Parsed as a browser does, which ignores tabs in "java\tscript:". */
function isSafe(href: string): boolean {
  try {
    return ['http:', 'https:', 'mailto:'].includes(new URL(href, 'https://relative.invalid').protocol);
  } catch {
    return false;
  }
}

/** The links that can be opened. */
export const linksIn = (nodes: InlineNode[]): Link[] => nodes.flatMap(node =>
  (!('children' in node) ? [] : node.type === 'link' && isSafe(node.href) ? [node] : linksIn(node.children)));

/** What is rendered: a choice, or the text between two (`index: null`). */
export interface Part extends Span {
  index: number | null;
}

/** Something with no text, such as an image, belongs to the gap if it is at the edge of a choice. */
export function overlaps(part: Part, { start, end }: Span): boolean {
  if (start < end) return part.start < end && start < part.end;
  return part.index === null ? part.start <= start && start <= part.end : part.start < start && start < part.end;
}

interface InlineRenderers {
  text: (span: Span) => ReactNode;
  link: (link: Link, content: ReactNode) => ReactNode;
}

/** What of `nodes` is within `part`, or null if there is none. Emphasis that crosses its edge is cut. */
export function renderInline(nodes: InlineNode[], part: Part, render: InlineRenderers): ReactNode[] | null {
  const rendered = nodes.map((node, i) => {
    const content = renderNode(node, part, render);
    return content === null ? null : <Fragment key={i}>{content}</Fragment>;
  });
  return rendered.some(content => content !== null) ? rendered : null;
}

function renderNode(node: InlineNode, part: Part, render: InlineRenderers): ReactNode {
  if (!('children' in node) && !overlaps(part, node.display)) return null;
  const content = 'children' in node ? renderInline(node.children, part, render) : null;
  const { start, end } = node.display;
  switch (node.type) {
    case 'text': return start < end ? render.text({ start: Math.max(start, part.start), end: Math.min(end, part.end) }) : null;
    case 'break': return <br />;
    case 'cut': return null;
    // OPEN: paths resolve as in <Image>, except that they are not yet made
    // relative to the authoring file. An image is never selectable itself.
    case 'image': return <img src={resolveContentPath(node.src)!} alt={node.alt} draggable={false} />;
    case 'emphasis': return content && <em>{content}</em>;
    case 'strong': return content && <strong>{content}</strong>;
    case 'link': return content && isSafe(node.href) ? render.link(node, content) : content;
    case 'key': return content;
  }
}
