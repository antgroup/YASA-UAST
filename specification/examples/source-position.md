# Look up a node by source position

`findNodeAtPosition(root, position, accept?)` returns the deepest matching
node or `undefined`. Pass a predicate as `accept` to ask for a particular
kind of node, such as the function enclosing a cursor position.

## Try a JavaScript example

In [class.js](../../parser-Java-Js/tests/benchmark/base/class.js), the first
constructor starts on line 2. Its name and the enclosing function overlap.
This example queries both in the [saved UAST](../../parser-Java-Js/tests/benchmark/base/class.js.json).

Start at the repository root in Bash with the dependencies for
`specification` installed. The example loads the local build.

```bash
cd specification
npm run build
node <<'NODE'
const { findNodeAtPosition } = require(".");
const root = require("../parser-Java-Js/tests/benchmark/base/class.js.json");
const start = { line: 2, column: 3 };
const end = { line: 2, column: 14 };
const inFile = { ...start, sourcefile: "class.js" };
const isName = node => node.type === "Identifier";
const isFunction = node => node.type === "FunctionDefinition";

const id = findNodeAtPosition(root, start, isName);
const fn = findNodeAtPosition(root, inFile, isFunction);
console.log("identifier", id?.name);
console.log("function", fn?.id?.name);
console.log("identifier with file", findNodeAtPosition(root, inFile, isName)?.name);
console.log("identifier at end", findNodeAtPosition(root, end, isName)?.name);
NODE
```

After the build messages, Node prints these four lines.

```text
identifier constructor
function constructor
identifier with file undefined
identifier at end undefined
```

The function records `loc.sourcefile` as `class.js`. Its identifier has a
range but no filename. A file filter requires an exact match on the node
itself. Children do not inherit a parent's filename. Omit `sourcefile`
to include nodes without a filename and search across files.

Use the parser's own line and column coordinates. Ranges include the start
and exclude the end. Here, column 3 is inside the identifier and column 14
is just past it. A zero-length range never matches.

## How the search chooses a node

Each lookup follows the whole tree through declared fields, including
function names. A child can have a location even when its parent has none,
or come from another file, as with a Go method and its receiver type.
Metadata and parent links are ignored.

The search visits each object once. For a shared node, the first path
determines its depth. Ties at the greatest depth go to the first match
in field and array order.
