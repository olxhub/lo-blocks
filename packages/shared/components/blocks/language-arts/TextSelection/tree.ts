// packages/shared/components/blocks/language-arts/TextSelection/tree.ts
//
// Helpers for walking the syntax tree that the grammar returns (types.ts).
// They work on the tree as parsed and on the tree after passage.ts has given
// its nodes their ranges in the display text.

import type { ContainerNode, InlineNode, SourceRange } from './types';

/**
 * The source range of a node that no author wrote: one built from another
 * block's plain text (target=). Diagnostics never point at these.
 */
export const NOWHERE: SourceRange = { start: 0, end: 0 };

/**
 * Every inline node under `nodes`, at any depth, in reading order. A
 * container such as emphasis comes before the nodes inside it.
 */
export function nodesIn<N extends { type: string; children?: any[] }>(
  nodes: readonly { children: N[] }[],
): N[] {
  return nodes.flatMap(node => node.children.flatMap(child =>
    [child, ...(child.children ? nodesIn<N>([child as { children: N[] }]) : [])]));
}

/** A bracketed stretch of the passage: [required], {optional} or ~~decoy~~. */
export type KeyNode = Extract<ContainerNode, { type: 'key' }>;
export const isKey = (node: InlineNode): node is KeyNode => node.type === 'key';
