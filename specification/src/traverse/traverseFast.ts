import { VISITOR_KEYS } from "../definitions";
import type * as t from "../ast-types/generated";
import { TRAVERSE_SKIP, TRAVERSE_STOP } from "./control";

/**
 * A prefix AST traversal implementation meant for simple searching
 * and processing. Return TRAVERSE_SKIP to skip a node's descendants
 * or TRAVERSE_STOP to end the current traversal.
 * Other return values are ignored. Nested traversals are independent.
 *
 * @example Find the first identifier outside nested functions.
 * ```ts
 * import { traverseFast, TRAVERSE_SKIP, TRAVERSE_STOP } from "@ant-yasa/uast-spec";
 *
 * let first: string | undefined;
 * traverseFast(root, node => {
 *   if (node.type === "FunctionDefinition") return TRAVERSE_SKIP;
 *   if (node.type === "Identifier") {
 *     first = node.name;
 *     return TRAVERSE_STOP;
 *   }
 * });
 * ```
 */
export default function traverseFast(
  node: t.Node | null | undefined,
  enter: (node: t.Node, opts?: any) => void,
  // todo(flow->ts) We could parametrize opts to T rather than any, so that the type is "forwarded" to the callback.
  opts?: any,
): void {
  visit(node, enter, opts || {});
}

function visit(
  node: t.Node | null | undefined,
  enter: (node: t.Node, opts?: any) => void,
  opts: any,
): boolean {
  if (!node) return false;
  const keys = VISITOR_KEYS[node.type];
  if (!keys) return false;

  const action: unknown = enter(node, opts);
  if (action === TRAVERSE_STOP) return true;
  if (action === TRAVERSE_SKIP) return false;

  for (const key of keys) {
    const subNode = node[key];

    if (Array.isArray(subNode)) {
      for (const child of subNode) {
        if (visit(child, enter, opts)) return true;
      }
    } else if (visit(subNode, enter, opts)) {
      return true;
    }
  }
  return false;
}
