// packages/shared/components/blocks/language-arts/TextSelection/_PassageView.tsx
//
// The document structure of a passage, as HTML. A passage is a flat list of
// blocks (types.ts); this file turns each into its element (<p>, <h3>, <li>,
// <blockquote>) and nests list items into lists.
//
// It knows nothing about selections. The caller passes `contentOf`, which
// supplies what goes inside each block's element (_annotations.tsx).
//
// The second half of the file, from Part on, renders a block's inline
// content: text, emphasis, links, images. _annotations.tsx calls it with
// callbacks for how to draw text and links, which is where the two views
// differ.

import React, { Fragment, type ReactNode } from 'react';
import { resolveContentPath } from '@/lib/content/contentPaths';
import type { Block, ChoiceIndex, InlineNode, Passage, TextRange } from './types';

/** A link node of the syntax tree: its href and its range of the display text. */
export type Link = Extract<InlineNode, { type: 'link' }>;

// An authored "#" becomes <h3>, since a passage sits in a page (<h1>) under a
// title (<h2>). "####" and anything deeper become <h6>.
const HEADINGS = ['h3', 'h4', 'h5', 'h6'] as const;

interface PassageViewProps {
  passage: Passage;
  /** What goes inside a block's element. */
  contentOf: (block: Block) => ReactNode;
}

export function PassageView({ passage, contentOf }: PassageViewProps) {
  const elements: ReactNode[] = [];
  for (let i = 0; i < passage.blocks.length; i++) {
    const block = passage.blocks[i];
    // Each block gets dir="auto", so that a passage can mix left-to-right and
    // right-to-left paragraphs.
    if (block.type === 'listItem') {
      // Gather this item and the list items that follow it, to render together.
      // The loop leaves `i` on the last of them.
      const items: ListItem[] = [block];
      let next = passage.blocks[i + 1];
      while (next?.type === 'listItem') {
        items.push(next);
        i++;
        next = passage.blocks[i + 1];
      }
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

/**
 * A flat run of list items as nested lists. Items are grouped into a <ul> or
 * an <ol> while they stay bulleted or numbered. An item indented further than
 * the one above it goes in a list inside that one:
 *
 *   - a          <ul><li>a
 *     - b            <ul><li>b</li></ul></li>
 *   - c          <li>c</li></ul>
 */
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
      entries.push(
        <li key={entries.length}>
          {contentOf(item)}
          {renderLists(nested, contentOf)}
        </li>,
      );
    }
    // dir on the list, not the item, so that markers are on the correct side.
    lists.push(ordinal === null
      ? <ul key={lists.length} dir="auto">{entries}</ul>
      : <ol key={lists.length} dir="auto" start={ordinal}>{entries}</ol>);
  }
  return lists;
}

/**
 * Whether an authored link may be shown as a link: http, https, mailto, or a
 * relative address. The href is parsed with URL, as a browser would parse it,
 * so disguised schemes such as "java\tscript:" are seen for what they are.
 */
function isSafe(href: string): boolean {
  try {
    const { protocol } = new URL(href, 'https://relative.invalid');
    return ['http:', 'https:', 'mailto:'].includes(protocol);
  } catch {
    return false;
  }
}

/** The safe links among `nodes`, at any depth. */
export function linksIn(nodes: InlineNode[]): Link[] {
  return nodes.flatMap(node => {
    if (!('children' in node)) return [];
    return node.type === 'link' && isSafe(node.href) ? [node] : linksIn(node.children);
  });
}

// --- Inline content ---

/**
 * A stretch of a block to render. It is either one choice, or text that is
 * not a choice (`choiceIndex: null`): the text between two choices, or, in
 * the Read view, the whole block.
 */
export interface Part extends TextRange {
  choiceIndex: ChoiceIndex | null;
}

/**
 * Whether a part includes a node, given the node's range. For a node with
 * text: whether they overlap. A node with no text, such as an image, has an
 * empty range; one that sits exactly at the edge of a choice goes to the part
 * beside the choice, so that an image is never inside a checkbox's label
 * unless it is strictly inside the choice.
 */
export function takes(part: Part, { start, end }: TextRange): boolean {
  if (start < end) return part.start < end && start < part.end;
  return part.choiceIndex === null
    ? part.start <= start && start <= part.end
    : part.start < start && start < part.end;
}

/** How the caller wants text and links drawn. */
interface InlineRenderers {
  text: (range: TextRange) => ReactNode;
  link: (link: Link, content: ReactNode) => ReactNode;
}

/**
 * The portion of `nodes` that lies within `part`, rendered. Null if nothing
 * does. Markup that extends past the part is cut at its edge: for the choice
 * "words" in "*new words*", the result is <em>words</em>.
 */
export function renderInline(
  nodes: InlineNode[], part: Part, render: InlineRenderers,
): ReactNode[] | null {
  const rendered = nodes.map((node, i) => {
    const content = renderNode(node, part, render);
    return content === null ? null : <Fragment key={i}>{content}</Fragment>;
  });
  return rendered.some(content => content !== null) ? rendered : null;
}

function renderNode(node: InlineNode, part: Part, render: InlineRenderers): ReactNode {
  if (!('children' in node) && !takes(part, node.display)) return null;
  const content = 'children' in node ? renderInline(node.children, part, render) : null;
  const { start, end } = node.display;
  switch (node.type) {
    case 'text':
      if (start >= end) return null;
      return render.text({ start: Math.max(start, part.start), end: Math.min(end, part.end) });
    case 'break': return <br />;
    case 'cut': return null;
    // An image cannot be selected. Its path is relative to the content root,
    // whichever file the passage is in.
    // TODO(later): resolve a relative path, of an image or a link, against the
    // file it was authored in. Missing: where that file is. For src= it is
    // known only in authoring.loadPassage(), at content load, which would have
    // to resolve the path there (the provider's resolveRelativePath) and keep
    // the result in the tree. A link's href is passed on as written.
    case 'image':
      return <img src={resolveContentPath(node.src)!} alt={node.alt} draggable={false} />;
    case 'emphasis': return content && <em>{content}</em>;
    case 'strong': return content && <strong>{content}</strong>;
    case 'link': return content && isSafe(node.href) ? render.link(node, content) : content;
    case 'key': return content;
  }
}
