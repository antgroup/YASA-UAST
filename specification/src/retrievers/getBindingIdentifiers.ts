import {
  isIdentifier,
  isDeclaration,
  isExportStatement,
  isFunctionDefinition,
  isSequence,
  isTupleExpression,
  isVariableDeclaration,
} from "../validators/generated";
import type * as t from "../ast-types/generated";

export { getBindingIdentifiers as default };

// Only declaration targets bind names. A tuple used as a value does not.
function addTupleBindings(tuple: t.TupleExpression, queue: t.Node[]) {
  for (const item of tuple.elements) {
    if (isIdentifier(item)) queue.push(item);
    else if (isTupleExpression(item)) addTupleBindings(item, queue);
  }
}

function getBindingIdentifiers(
  node: t.Node,
  duplicates: true,
  outerOnly?: boolean,
): Record<string, Array<t.Identifier>>;

function getBindingIdentifiers(
  node: t.Node,
  duplicates?: false,
  outerOnly?: boolean,
): Record<string, t.Identifier>;

function getBindingIdentifiers(
  node: t.Node,
  duplicates?: boolean,
  outerOnly?: boolean,
): Record<string, t.Identifier> | Record<string, Array<t.Identifier>>;

/**
 * Return a list of binding identifiers associated with the input `node`.
 */
function getBindingIdentifiers(
  node: t.Node,
  duplicates?: boolean,
  outerOnly?: boolean,
): Record<string, t.Identifier> | Record<string, Array<t.Identifier>> {
  let search = [].concat(node);
  const ids = Object.create(null);

  while (search.length) {
    const id = search.shift();
    if (!id) continue;

    const keys = getBindingIdentifiers.keys[id.type];

    if (isIdentifier(id)) {
      if (duplicates) {
        const _ids = (ids[id.name] = ids[id.name] || []);
        _ids.push(id);
      } else {
        ids[id.name] = id;
      }
      continue;
    }

    // An export of an existing name does not introduce a local binding.
    if (isExportStatement(id)) {
      if (isDeclaration(id.argument)) search.push(id.argument);
      continue;
    }

    // A catch parameter can group declarations in a Sequence. Do not
    // treat every expression in a sequence as a binding position.
    if (isSequence(id)) {
      // Keep grouped declarations ahead of later siblings in the queue.
      search = id.expressions.filter(item => isVariableDeclaration(item)).concat(search);
      continue;
    }

    if (outerOnly && isFunctionDefinition(id)) {
      search.push(id.id);
      continue;
    }

    if (keys) {
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        if (key === "id" && isVariableDeclaration(id) && isTupleExpression(id.id)) {
          addTupleBindings(id.id, search);
        } else if (id[key]) {
          search = search.concat(id[key]);
        }
      }
    }
  }

  // $FlowIssue Object.create() seems broken
  return ids;
}

/**
 * Mapping of types to their identifier keys.
 */
getBindingIdentifiers.keys = {
  DeclareClass: ["id"],
  DeclareFunction: ["id"],
  DeclareModule: ["id"],
  DeclareVariable: ["id"],
  DeclareInterface: ["id"],
  DeclareTypeAlias: ["id"],
  DeclareOpaqueType: ["id"],
  InterfaceDeclaration: ["id"],
  TypeAlias: ["id"],
  OpaqueType: ["id"],

  CatchClause: ["parameter", "param"],
  LabeledStatement: ["label"],
  UnaryExpression: ["argument"],
  AssignmentExpression: ["left"],

  ImportSpecifier: ["local"],
  ImportNamespaceSpecifier: ["local"],
  ImportDefaultSpecifier: ["local"],
  ImportDeclaration: ["specifiers"],

  ExportSpecifier: ["exported"],
  ExportNamespaceSpecifier: ["exported"],
  ExportDefaultSpecifier: ["exported"],

  FunctionDefinition: ["id", "parameters"],
  FunctionDeclaration: ["id", "params"],
  FunctionExpression: ["id", "params"],
  ArrowFunctionExpression: ["params"],
  ObjectMethod: ["params"],
  ClassMethod: ["params"],
  ClassPrivateMethod: ["params"],

  ForInStatement: ["left"],
  ForOfStatement: ["left"],

  ClassDefinition: ["id"],
  ClassDeclaration: ["id"],
  ClassExpression: ["id"],

  RestElement: ["argument"],
  UpdateExpression: ["argument"],

  ObjectProperty: ["value"],

  AssignmentPattern: ["left"],
  ArrayPattern: ["elements"],
  ObjectPattern: ["properties"],

  VariableDeclaration: ["id", "declarations"],
  VariableDeclarator: ["id"],
};
