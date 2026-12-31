import {
  isExpression,
  isExpressionStatement,
  isIfStatement,
  isNoop,
  isScopedStatement,
  isSequence,
  isStatement,
} from "../validators/generated";
import { sequence, conditionalExpression } from "../builders/generated";
import type * as t from "../ast-types/generated";
import type { Scope } from "./Scope";

// ReturnStatement, SwitchStatement and declarations also have the Expression
// alias. A Sequence can contain arbitrary instructions, not just values.
function isValue(node: t.Node): node is t.Expression {
  if (isSequence(node)) {
    return node.expressions.length > 0 && node.expressions.every(isValue);
  }
  return isExpression(node) && !isStatement(node);
}

function undefinedValue(scope: Scope): t.Expression | undefined {
  if (typeof scope?.buildUndefinedNode !== "function") return;
  const value = scope.buildUndefinedNode();
  if (isValue(value)) return value;
}

function convert(node: t.Node, scope: Scope): t.Expression | undefined {
  if (isScopedStatement(node)) {
    if (node.id) return;
    return gatherSequenceExpressions(node.body, scope);
  }

  if (isIfStatement(node)) {
    if (!isValue(node.test)) return;
    const consequent = convert(node.consequent, scope);
    if (!consequent) return;
    const alternative = node.alternative
      ? convert(node.alternative, scope)
      : undefinedValue(scope);
    if (!alternative) return;
    return conditionalExpression(node.test, consequent, alternative);
  }

  const value = isExpressionStatement(node) ? node.expression : node;
  if (isNoop(value)) return undefinedValue(scope);
  if (isValue(value)) return value;
}

export default function gatherSequenceExpressions(
  nodes: ReadonlyArray<t.Node>,
  scope: Scope,
): t.Expression | undefined {
  if (!nodes.length) return undefinedValue(scope);

  const exprs: t.Expression[] = [];
  for (const node of nodes) {
    const value = convert(node, scope);
    if (!value) return;
    exprs.push(value);
  }
  return exprs.length === 1 ? exprs[0] : sequence(exprs);
}
