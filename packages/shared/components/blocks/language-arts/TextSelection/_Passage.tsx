// packages/shared/components/blocks/language-arts/TextSelection/_Passage.tsx
//
// Passage tree -> HTML elements. Knows nothing of selection: the caller
// supplies the element for each piece of text.

import React, { Fragment, type ReactNode } from 'react';
import { resolveContentPath } from '@/lib/content/contentPaths';
import type { Block, InlineNode, Passage as PassageModel, Span } from './types';

/** What is displayed as a choice, or the text between choices (`choice: null`). */
export type Part = Span & { choice: number | null };

type PartRenderer = (part: Part, content: ReactNode) => ReactNode;

// "#" is <h3>: a passage is embedded in a page (h1) with activity titles (h2).
const HEADINGS = ['h3', 'h4', 'h5', 'h6'] as const;

export function Passage({ passage, renderPart }: { passage: PassageModel; renderPart: PartRenderer }) {
  const contentOf = (block: Block) => partsOf(passage, block).map((part, i) => {
    const content = clip(block.children, part, passage.text);
    return content && <Fragment key={i}>{renderPart(part, content)}</Fragment>;
  });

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

/** Choices of a block and the gaps around them. A gap may be empty of text but hold an image. */
function partsOf({ choices }: PassageModel, { display }: Block): Part[] {
  const parts: Part[] = [];
  let at = display.start;
  choices.forEach(({ start, end }, choice) => {
    if (start < display.start || end > display.end) return;
    parts.push({ start: at, end: start, choice: null }, { start, end, choice });
    at = end;
  });
  parts.push({ start: at, end: display.end, choice: null });
  return parts;
}

/**
 * What of `nodes` is within `part`, or null if there is none. Emphasis that
 * crosses a choice's edge becomes two elements, so that a choice is always one.
 */
function clip(nodes: InlineNode[], part: Part, text: string): ReactNode[] | null {
  const clipped = nodes.map((node, i) => {
    if ('children' in node) {
      const content = clip(node.children, part, text);
      if (!content) return null;
      switch (node.type) {
        case 'emphasis': return <em key={i}>{content}</em>;
        case 'strong': return <strong key={i}>{content}</strong>;
        // OPEN: a link inside something clickable needs its own interaction
        // design, so for now a link is only its text.
        case 'link':
        case 'key': return <Fragment key={i}>{content}</Fragment>;
      }
    }
    const { start, end } = node.display;
    const within = start < end
      ? start < part.end && part.start < end
      // Something with no text, at the edge of a choice, belongs to the gap.
      : part.choice === null
        ? part.start <= start && start <= part.end
        : part.start < start && start < part.end;
    if (!within) return null;
    switch (node.type) {
      case 'text': return text.slice(Math.max(start, part.start), Math.min(end, part.end)) || null;
      case 'break': return <br key={i} />;
      case 'cut': return null;
      // OPEN: paths resolve as in <Image>, except that they are not yet made
      // relative to the authoring file. An image is never selectable itself.
      case 'image': return <img key={i} src={resolveContentPath(node.src)!} alt={node.alt} />;
    }
  });
  return clipped.some(content => content !== null) ? clipped : null;
}
