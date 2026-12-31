import { VISITOR_KEYS } from "../definitions";
import type * as t from "../ast-types/generated";
import { TRAVERSE_SKIP, TRAVERSE_STOP } from "./control";

export type TraversalAncestors = Array<{
  node: t.Node;
  key: string;
  index?: number;
}>;

export type TraversalHandler<T> = (
  this: undefined,
  node: t.Node,
  parent: TraversalAncestors,
  state: T,
) => void;

export type TraversalHandlers<T> = {
  enter?: TraversalHandler<T>;
  exit?: TraversalHandler<T>;
};

/**
 * A general AST traversal with both prefix and postfix handlers, and a
 * state object. Exposes ancestry data to each handler so that more complex
 * AST data can be taken into account.
 * Return TRAVERSE_SKIP from enter to skip children, or TRAVERSE_STOP
 * from either handler to stop without running any further callbacks.
 */
export default function traverse<T>(
  node: t.Node,
  handlers: TraversalHandler<T> | TraversalHandlers<T>,
  state?: T,
): void {
  if (typeof handlers === "function") {
    handlers = { enter: handlers };
  }

  const { enter, exit } = handlers as TraversalHandlers<T>;

  traverseSimpleImpl(node, enter, exit, state, []);
}

function traverseSimpleImpl<T>(
  node: any,
  enter: Function | undefined,
  exit: Function | undefined,
  state: T | undefined,
  ancestors: TraversalAncestors,
): boolean {
  const keys = VISITOR_KEYS[node.type];
  if (!keys) return false;

  const action = enter?.(node, ancestors, state);
  if (action === TRAVERSE_STOP) return true;
  if (action === TRAVERSE_SKIP) {
    return exit?.(node, ancestors, state) === TRAVERSE_STOP;
  }

  for (const key of keys) {
    const subNode = node[key];

    if (Array.isArray(subNode)) {
      for (let i = 0; i < subNode.length; i++) {
        const child = subNode[i];
        if (!child) continue;

        ancestors.push({
          node,
          key,
          index: i,
        });

        const stopped = traverseSimpleImpl(child, enter, exit, state, ancestors);
        ancestors.pop();
        if (stopped) return true;
      }
    } else if (subNode) {
      ancestors.push({
        node,
        key,
      });

      const stopped = traverseSimpleImpl(subNode, enter, exit, state, ancestors);
      ancestors.pop();
      if (stopped) return true;
    }
  }

  return exit?.(node, ancestors, state) === TRAVERSE_STOP;
}
