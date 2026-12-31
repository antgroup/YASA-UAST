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

## Regenerate the Markdown specification

After installing dependencies, run `npm run build` and then `npm run gen-spec` in this directory.
The second command replaces `specification.md` only after the new document has been written successfully.
To preview the Markdown on stdout, run `node scripts/generators/specification.js`.

Run `node --test test/gen-spec.test.cjs` after building to check both success and failure in a temporary directory.
