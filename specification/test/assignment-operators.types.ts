import { assignmentExpression, identifier, type AssignmentExpression } from "..";

const left = identifier("value");
const right = identifier("fallback");
const operators = ["||=", "&&=", "??="] as const;

// Check the node field and the builder independently.
const valid: readonly AssignmentExpression["operator"][] = operators;
for (const op of operators) {
  assignmentExpression(left, right, op);
}

// @ts-expect-error A plain logical operator cannot be stored on an assignment.
const invalid: AssignmentExpression["operator"] = "||";
// @ts-expect-error The builder must not accept a plain logical operator either.
assignmentExpression(left, right, "??");
