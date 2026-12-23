// packages/shared/components/blocks/language-arts/TextSelection/_Passage.tsx
//
// Passage tree -> HTML elements. Knows nothing of selection: the caller
// supplies the element for each piece of text.

import React, { Fragment, type ReactNode } from 'react';
import { resolveContentPath } from '@/lib/content/contentPaths';
import type { Block, InlineNode, Span, TextSelectionModel } from './types';

/** A unit, or the text between units (`unit: null`). */
export type Piece = Span & { unit: number | null };

type PieceRenderer = (piece: Piece, content: ReactNode) => ReactNode;

// "#" is <h3>: a passage is embedded in a page (h1) with activity titles (h2).
const HEADINGS = ['h3', 'h4', 'h5', 'h6'] as const;

export function Passage({ model, renderPiece }: { model: TextSelectionModel; renderPiece: PieceRenderer }) {
  const contentOf = (block: Block) => piecesOf(model, block).map((piece, i) => {
    const content = clip(block.children, piece, model.text);
    return content && <Fragment key={i}>{renderPiece(piece, content)}</Fragment>;
  });

  const elements: ReactNode[] = [];
  for (let i = 0; i < model.blocks.length; i++) {
    const block = model.blocks[i];
    // dir="auto" on each block: a passage may mix scripts.
    if (block.type === 'listItem') {
      const items: ListItem[] = [];
      for (let next: Block = block; next?.type === 'listItem'; next = model.blocks[++i]) items.push(next);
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

/** Units of a block and the gaps around them. A gap may be empty of text but hold an image. */
function piecesOf({ units }: TextSelectionModel, { display }: Block): Piece[] {
  const pieces: Piece[] = [];
  let at = display.start;
  units.forEach((unit, i) => {
    const { start, end } = unit.display;
    if (!unit.selectable || start < display.start || end > display.end) return;
    pieces.push({ start: at, end: start, unit: null }, { start, end, unit: i });
    at = end;
  });
  pieces.push({ start: at, end: display.end, unit: null });
  return pieces;
}

/**
 * The part of `nodes` within `piece`, or null if there is none. Emphasis that
 * crosses a unit's edge becomes two elements, so that a unit is always one.
 */
function clip(nodes: InlineNode[], piece: Piece, text: string): ReactNode[] | null {
  const parts = nodes.map((node, i) => {
    if ('children' in node) {
      const content = clip(node.children, piece, text);
      if (!content) return null;
      switch (node.type) {
        case 'emphasis': return <em key={i}>{content}</em>;
        case 'strong': return <strong key={i}>{content}</strong>;
        // OPEN: a link inside something clickable needs its own interaction
        // design, so for now a link is only its text.
        case 'link':
        case 'annotation': return <Fragment key={i}>{content}</Fragment>;
      }
    }
    const { start, end } = node.display;
    const within = start < end
      ? start < piece.end && piece.start < end
      // Something with no text, at the edge of a unit, belongs to the gap.
      : piece.unit === null
        ? piece.start <= start && start <= piece.end
        : piece.start < start && start < piece.end;
    if (!within) return null;
    switch (node.type) {
      case 'text': return text.slice(Math.max(start, piece.start), Math.min(end, piece.end)) || null;
      case 'break': return <br key={i} />;
      case 'mark': return null;
      // OPEN: paths resolve as in <Image>, except that they are not yet made
      // relative to the authoring file. An image is never selectable itself.
      case 'image': return <img key={i} src={resolveContentPath(node.src)!} alt={node.alt} />;
    }
  });
  return parts.some(part => part !== null) ? parts : null;
}
