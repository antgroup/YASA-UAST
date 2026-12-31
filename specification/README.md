# @ant-yasa/uast-spec

> UAST specification is a Lodash-esque utility library for Unified-AST(UAST) nodes

## Look up a source position

Given a UAST node `root`, find the deepest node at a position or restrict
the search to an enclosing declaration.

```ts
import { findNodeAtPosition } from "@ant-yasa/uast-spec";

const point = { sourcefile: "src/math.js", line: 4, column: 8 };
const node = findNodeAtPosition(root, point);
const fn = findNodeAtPosition(root, point, n => n.type === "FunctionDefinition");
```

Use the parser's own line and column coordinates. A range includes its
start and excludes its end. Omit `sourcefile` to search across files, or
supply the exact path recorded in `loc.sourcefile`. Children can come from
other files, so a lookup visits the whole tree. The first match at the
greatest depth wins. A lookup with no match returns `undefined`.

## Install

Using npm:

```sh
npm install --save-dev @ant-yasa/uast-spec
```

or using yarn:

```sh
yarn add @ant-yasa/uast-spec --dev
```
