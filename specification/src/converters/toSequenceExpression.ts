import gatherSequenceExpressions from "./gatherSequenceExpressions";
import type * as t from "../ast-types/generated";
import type { Scope } from "./Scope";

/**
 * Convert expressions, expression statements, unnamed blocks and if statements
 * in order. A single input returns its expression directly. Missing alternatives,
 * empty blocks and Noop use the scope's undefined expression.
 *
 * Empty input or any unsupported statement cancels the whole conversion.
 * UAST declarations do not distinguish var from let/const, so never hoist them.
 */
export default function toSequenceExpression(
  nodes: readonly [t.Node, t.Node, ...t.Node[]],
  scope: Scope,
): t.Sequence | undefined;
export default function toSequenceExpression(
  nodes: ReadonlyArray<t.Node>,
  scope: Scope,
): t.Expression | undefined;
export default function toSequenceExpression(
  nodes: ReadonlyArray<t.Node>,
  scope: Scope,
): t.Expression | undefined {
  if (!nodes?.length) return;
  return gatherSequenceExpressions(nodes, scope);
}
