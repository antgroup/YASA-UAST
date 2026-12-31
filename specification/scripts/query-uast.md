# Locate nodes in a saved UAST

From `specification/`, run `npm run build` first. Use Node.js 18 or later.
The command reads one JSON snapshot. It does not run a parser or refresh the file.

```sh
node scripts/query-uast.mjs ../parser-Java-Js/tests/benchmark/base/temp.js.json FunctionDefinition --name constructor
node scripts/query-uast.mjs ../parser-PHP/tests/benchmark/base/closure-class.php.json FunctionDefinition --name build --json
node scripts/query-uast.mjs ../parser-Go/examples/bufChan.go.json FunctionDefinition --name goRoutineA
```

The first example locates the constructor at `temp.js:239:3` and prints
`/body/9/body/0`. The last column is a JSON Pointer into the original file.
For Go snapshots it includes the package and file keys. A slash within a
key is escaped as `~1` and a tilde as `~0`.

- Pass a concrete node type from the built specification. The optional
  `--name` filter matches an Identifier or a node's Identifier `id` exactly.
- The search follows declared fields, including declaration ids. It skips
  metadata and locations. Source positions are printed as stored.
- Use `--json` for a list of matches. A root match has the empty pointer.
  No matches produce an empty list and a successful exit. Unsupported input,
  unknown types and invalid options result in a nonzero exit.

Run `node --test test/query-uast.test.cjs` to check the command.
