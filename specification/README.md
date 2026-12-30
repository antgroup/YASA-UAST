# @ant-yasa/uast-spec

> UAST specification is a Lodash-esque utility library for Unified-AST(UAST) nodes

## Install

Using npm:

```sh
npm install --save-dev @ant-yasa/uast-spec
```

or using yarn:

```sh
yarn add @ant-yasa/uast-spec --dev
```

## Check generated helpers

From the repository's `specification` directory, install the development
dependencies and run the check **before** regenerating files. Use Node.js 20
or later for this development command.

```sh
npm install
npm run check:generated
npm run --silent check:generated -- --json
```

The check builds a temporary copy inside this directory and runs the same
Gulp tasks as `npm run generate`. It leaves your sources and existing `dist`
untouched. Review the reported differences before regenerating, especially
when you have local edits.

| Exit | JSON status | Meaning |
| --- | --- | --- |
| 0 | `ok` | Outputs match. CRLF is normalized and formatting-only differences are informational. |
| 1 | `drift` | Files are missing or differ after formatting. Missing files are listed first and prevent the build. |
| 2 | `error` | The check could not finish. See `message` for details. |

JSON reports include a `files` array on a completed comparison. Each changed
file has a `firstDifference` with a one-based line number and both lines of
text **after formatting**. Run the integration tests with
`node --test test/check-generated.test.cjs`.
