# @ant-yasa/uast-spec

> UAST specification is a Lodash-esque utility library for Unified-AST(UAST) nodes

## Look up node definitions locally

After installing dependencies, run `npm run build` in this directory. Rebuild after
editing definitions. These queries read the compiled package without writing files.

```sh
npm run --silent describe
npm run --silent describe -- FunctionDefinition
npm run --silent describe -- Loop --json
```

Omit the name to list nodes and aliases. An alias lists its member nodes.
A node shows builder argument order, visitor keys, aliases and fields.
For example, `FunctionDefinition` takes `id` first but visits `parameters` first.
A question mark marks an optional field. Types use the documentation formatter.

Use `--json` with any query for machine-readable output. Names are case-sensitive.
Invalid requests exit with status 2 and report the error on stderr.

## Install

Using npm:

```sh
npm install --save-dev @ant-yasa/uast-spec
```

or using yarn:

```sh
yarn add @ant-yasa/uast-spec --dev
```
