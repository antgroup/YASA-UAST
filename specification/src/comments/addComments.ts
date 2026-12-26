import type * as t from "../ast-types/generated";

/**
 * Add comments of certain type to a node.
 */
export default function addComments<T extends t.Node>(
  node: T,
  type: string,
  comments: ReadonlyArray<unknown>,
): T {
  if (!comments || !node) return node;

  const key = `${type}Comments`;

  if (node[key]) {
    if (type === "leading") {
      node[key] = comments.concat(node[key]);
    } else {
      node[key].push(...comments);
    }
  } else {
    // Later additions can push into this array, so keep the caller's input separate.
    node[key] = comments.slice();
  }

  return node;
}
