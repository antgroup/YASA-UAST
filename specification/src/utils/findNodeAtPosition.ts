import type { Node, SourceLocation } from "../ast-types/generated";
import { NODE_FIELDS } from "../definitions";
import isNode from "../validators/isNode";

type Point = SourceLocation["start"];

function before(a: Point, b: Point): boolean {
  return a.line < b.line || (a.line === b.line && a.column < b.column);
}

/**
 * Find the deepest node containing a source position, optionally restricted
 * to one file or to nodes accepted by a predicate. Ranges are [start, end).
 * Use the coordinates and exact sourcefile string supplied by the parser.
 *
 * Visits each node once in field order. Equal-depth matches keep the first
 * result. A child may have a location even when its parent has none, or
 * belong to a different file (e.g. a Go method under its receiver type).
 */
export default function findNodeAtPosition(
  root: Node,
  position: Point & Pick<SourceLocation, "sourcefile">,
  accept?: (node: Node) => boolean,
): Node | undefined {
  const stack = [{ node: root, depth: 0 }];
  const seen = new Set<Node>();
  let result: Node | undefined;
  let bestDepth = -1;

  while (stack.length) {
    const { node, depth } = stack.pop()!;
    if (seen.has(node)) continue;
    seen.add(node);

    const loc = node.loc;
    if (
      depth > bestDepth &&
      loc?.start && loc.end &&
      (position.sourcefile == null || loc.sourcefile === position.sourcefile) &&
      !before(position, loc.start) && before(position, loc.end) &&
      (!accept || accept(node))
    ) {
      result = node;
      bestDepth = depth;
    }

    // Include declared children omitted from VISITOR_KEYS, such as function
    // names. Ignore runtime links such as parent and metadata.
    const fields = Object.keys(NODE_FIELDS[node.type] || {});
    for (let i = fields.length - 1; i >= 0; i--) {
      const child = node[fields[i]];
      if (Array.isArray(child)) {
        for (let j = child.length - 1; j >= 0; j--) {
          if (isNode(child[j])) stack.push({ node: child[j], depth: depth + 1 });
        }
      } else if (isNode(child)) {
        stack.push({ node: child, depth: depth + 1 });
      }
    }
  }

  return result;
}
