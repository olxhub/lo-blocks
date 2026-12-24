// packages/shared/components/blocks/language-arts/TextSelection/_PassageView.tsx
//
// The document structure of a passage, as HTML. A passage is a flat list of
// text blocks (types.ts); this file turns each into its element (<p>, <h3>,
// <li>, <blockquote>) and nests list items into lists.
//
// It knows nothing about selections. The caller passes `contentOf`, which
// supplies what goes inside each text block's element (_annotations.tsx).
//
// The second half of the file, from TextSlice on, renders a text block's
// inline content: text, emphasis, links, images. _annotations.tsx calls it
// with callbacks for how to draw text and links, which is where the two
// renderings differ.

import React, { Fragment, type ReactNode } from 'react';
import { resolveContentPath } from '@/lib/content/contentPaths';
import type { InlineNode, Passage, SelectableIndex, TextBlock, TextRange } from './types';

/** A link node of the syntax tree: its href and its range of the display text. */
export type Link = Extract<InlineNode, { type: 'link' }>;

// An authored "#" becomes <h3>, since a passage sits in a page (<h1>) under a
// title (<h2>). "####" and anything deeper become <h6>.
const HEADINGS = ['h3', 'h4', 'h5', 'h6'] as const;

interface PassageViewProps {
  passage: Passage;
  /** What goes inside a text block's element. */
  contentOf: (textBlock: TextBlock) => ReactNode;
}

export function PassageView({ passage, contentOf }: PassageViewProps) {
  const elements: ReactNode[] = [];
  for (let i = 0; i < passage.textBlocks.length; i++) {
    const textBlock = passage.textBlocks[i];
    // Each text block gets dir="auto", so that a passage can mix left-to-right
    // and right-to-left paragraphs.
    if (textBlock.type === 'listItem') {
      // Gather this item and the list items that follow it, to render together.
      // The loop leaves `i` on the last of them.
      const items: ListItem[] = [textBlock];
      let next = passage.textBlocks[i + 1];
      while (next?.type === 'listItem') {
        items.push(next);
        i++;
        next = passage.textBlocks[i + 1];
      }
      elements.push(<Fragment key={i}>{renderLists(items, contentOf)}</Fragment>);
    } else if (textBlock.type === 'heading') {
      const Heading = HEADINGS[Math.min(textBlock.level, HEADINGS.length) - 1];
      elements.push(<Heading key={i} dir="auto">{contentOf(textBlock)}</Heading>);
    } else if (textBlock.type === 'blockquote') {
      elements.push(<blockquote key={i} dir="auto"><p>{contentOf(textBlock)}</p></blockquote>);
    } else {
      elements.push(<p key={i} dir="auto">{contentOf(textBlock)}</p>);
    }
  }
  return <>{elements}</>;
}

type ListItem = Extract<TextBlock, { type: 'listItem' }>;

/**
 * A flat run of list items as nested lists. Items are grouped into a <ul> or
 * an <ol> while they stay bulleted or numbered. An item indented further than
 * the one above it goes in a list inside that one:
 *
 *   - a          <ul><li>a
 *     - b            <ul><li>b</li></ul></li>
 *   - c          <li>c</li></ul>
 */
function renderLists(
  items: ListItem[], contentOf: (textBlock: TextBlock) => ReactNode,
): ReactNode[] {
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
 * A slice of a text block to render. It is either one selectable span, or
 * text that is not a selectable span (`selectableIndex: null`): the text
 * between two selectable spans, or, in the read-only rendering, the whole
 * text block.
 */
export interface TextSlice extends TextRange {
  selectableIndex: SelectableIndex | null;
}

/**
 * Whether a slice includes a node, given the node's range. For a node with
 * text: whether they overlap. A node with no text, such as an image, has an
 * empty range; one that sits exactly at the edge of a selectable span goes to
 * the slice beside the selectable span, so that an image is never inside a
 * checkbox's label unless it is strictly inside the selectable span.
 */
export function takes(slice: TextSlice, { start, end }: TextRange): boolean {
  if (start < end) return slice.start < end && start < slice.end;
  return slice.selectableIndex === null
    ? slice.start <= start && start <= slice.end
    : slice.start < start && start < slice.end;
}

/** How the caller wants text and links drawn. */
interface InlineRenderers {
  text: (range: TextRange) => ReactNode;
  link: (link: Link, content: ReactNode) => ReactNode;
}

/**
 * The portion of `nodes` that lies within `slice`, rendered. Null if nothing
 * does. Markup that extends past the slice is cut at its edge: for the
 * selectable span "words" in "*new words*", the result is <em>words</em>.
 */
export function renderInline(
  nodes: InlineNode[], slice: TextSlice, render: InlineRenderers,
): ReactNode[] | null {
  const rendered = nodes.map((node, i) => {
    const content = renderNode(node, slice, render);
    return content === null ? null : <Fragment key={i}>{content}</Fragment>;
  });
  return rendered.some(content => content !== null) ? rendered : null;
}

function renderNode(node: InlineNode, slice: TextSlice, render: InlineRenderers): ReactNode {
  if (!('children' in node) && !takes(slice, node.display)) return null;
  const content = 'children' in node ? renderInline(node.children, slice, render) : null;
  const { start, end } = node.display;
  switch (node.type) {
    case 'text':
      if (start >= end) return null;
      return render.text({ start: Math.max(start, slice.start), end: Math.min(end, slice.end) });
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
