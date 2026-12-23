// packages/shared/components/blocks/language-arts/TextSelection/tree.ts
//
// Walking the syntax tree, placed (with display ranges) or not.

import type { ContainerNode, InlineNode, SourceRange } from './types';

/** The source range of plain text, which has no authored source. */
export const NOWHERE: SourceRange = { start: 0, end: 0 };

/** Every inline node, containers before their contents. */
export function nodesIn<N extends { type: string; children?: any[] }>(
  nodes: readonly { children: N[] }[],
): N[] {
  return nodes.flatMap(node => node.children.flatMap(child =>
    [child, ...(child.children ? nodesIn<N>([child as { children: N[] }]) : [])]));
}

/** What the author bracketed. */
export type KeyNode = Extract<ContainerNode, { type: 'key' }>;
export const isKey = (node: InlineNode): node is KeyNode => node.type === 'key';
