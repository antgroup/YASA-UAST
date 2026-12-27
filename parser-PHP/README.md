# @ant-yasa/uast-parser-php

PHP parser for YASA-UAST.

## Install

```sh
npm install
```

## Check benchmark pairs

`npm run check:benchmarks` checks filenames in `tests/benchmark/base` without
parsing PHP or writing snapshots. It reports missing and orphaned `.php.json`
files and exits with a nonzero status if any pairs are incomplete or no
`.php` samples are found. Only files directly in the directory are checked.

Run the pairing tests with `npm test -- tests/check-benchmarks.test.ts`.

## Test

```sh
npm test
```

## Build

```sh
npm run build
```
