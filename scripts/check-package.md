# Check npm package contents before release

Install dependencies and run `npm run build` in each package you want to check.
From the repository root, check all three packages or pass the directory names
of the packages you built.

```sh
node scripts/check-package.cjs
node scripts/check-package.cjs parser-PHP parser-Java-Js
```

The command reads the file list from `npm pack --dry-run --json --ignore-scripts`.
It does not publish, install dependencies, run package hooks or write a tarball.
It verifies both `main` and `types` and follows static relative imports through
the listed files. A compiled file can be present locally but excluded from
the package. For example, excluding the PHP implementation yields:

```text
parser-PHP: dist/src/index.js -> ./parser missing from npm package
```

Exit status is 0 for success, 1 for missing package contents and 2 for a usage
or tool error. The count includes only reachable files, not every packed file.

This check targets the repository's CommonJS, JSON and TypeScript declaration
layouts, including directory index files. It does not validate external packages,
computed imports, package exports maps or runtime behavior.

With the specification dependencies installed, run
`node --test scripts/check-package.test.cjs` for isolated npm packing tests.
