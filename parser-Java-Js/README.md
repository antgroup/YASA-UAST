# @ant-yasa/uast-parser-java-js

> UAST specification is a Lodash-esque utility library for Unified-AST(UAST) nodes

## Install

Using npm:

```sh
npm install --save-dev @ant-yasa/uast-parser-java-js
```

or using yarn:

```sh
yarn add @ant-yasa/uast-parser-java-js --dev
```

## Selecting a parser

```ts
import { LanguageType, Parser } from '@ant-yasa/uast-parser-java-js'

const parser = new Parser(null)
const java = parser.parse('class Demo {}', { filename: 'Demo.java' })
const js = parser.parse('const n = 1', { language: LanguageType.LANG_JAVASCRIPT })
```

An explicit per-call language takes precedence over the constructor language.
Otherwise, a `.java` extension selects Java (case-insensitive), with JavaScript
as the default. A per-call path replaces the constructor path for that call.
If both path options are given, `filename` selects the parser and `sourcefile`
labels source locations. Either option can be used on its own.
