# @ant-yasa/uast-parser-php

PHP parser for YASA-UAST.

## Install

```sh
npm install
```

## Test

```sh
npm test
```

To update one snapshot, pass the exact filename from `tests/benchmark/base`:

```sh
npm test -- --refresh --sample basic.php
```

An empty, unknown or repeated `--sample` fails before any snapshots are written.
Omitting `--sample` refreshes **all** snapshots, even with Mocha's `--grep`.
Use `--refresh` with Mocha because it reserves `-r` for `--require`.

Run the refresh tests alongside the benchmarks with `npm test -- tests/refresh.test.ts`.

## Build

```sh
npm run build
```
