# Compare two compiled UAST specifications

Run from `specification/` with dependencies installed. Before changing definitions,
capture the public node metadata from a fresh build.

```sh
npm run build
node scripts/compare-spec.mjs --snapshot > before.json
```

Keep the snapshot outside the build output. After editing definitions, rebuild
and compare. The input is JSON data. The command only imports the local build.

```sh
npm run build
node scripts/compare-spec.mjs before.json
node scripts/compare-spec.mjs before.json --json
```

The default report lists added, removed and changed paths. JSON output is an
array of changes with `path`, `kind` and the applicable `before` and `after` values.
For example, a change to accepted assignment operators appears at
`AssignmentExpression.fields.operator.type`.

Exit status is 0 for identical metadata, 1 for differences and 2 for invalid
input or a failed comparison. Run `node --test test/compare-spec.test.cjs`
after building to check all three outcomes.

The snapshot covers node membership, builder and visitor order, aliases,
field optionality, defaults and the type descriptions used in the Markdown
reference. It cannot detect changes to validator implementations that keep
the same description. Review the differences before deciding whether a
consumer needs migration.
