import 'mocha';
import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
// @ts-ignore
import fastGlob from 'fast-glob';
import { init, parse } from '../src/parser';

function getCurrentVersion(): string {
    return process.env.UAST_VERSION || require('../package.json').version;
}

function normalizeAst(ast: any, currentSourceFile: string, currentVersion: string): any {
    if (!ast || typeof ast !== 'object') return ast;

    const cloned = Array.isArray(ast) ? [...ast] : { ...ast };

    for (const key in cloned) {
        if (!Object.prototype.hasOwnProperty.call(cloned, key)) continue;

        if (key === 'sourcefile' && typeof cloned[key] === 'string') {
            cloned[key] = currentSourceFile;
        } else if (key === 'version' && typeof cloned[key] === 'string') {
            cloned[key] = currentVersion;
        } else if (key === '_meta' && cloned[key]?.origin) {
            const meta = { ...cloned[key] };
            delete meta.origin;
            cloned[key] = normalizeAst(meta, currentSourceFile, currentVersion);
        } else {
            cloned[key] = normalizeAst(cloned[key], currentSourceFile, currentVersion);
        }
    }

    return cloned;
}

function refreshUastJson() {
    const baseDir = path.join(__dirname, 'benchmark', 'base');
    const phpFiles = fastGlob.sync('*.php', { cwd: baseDir });
    const currentVersion = getCurrentVersion();

    for (const file of phpFiles) {
        const fullPath = path.join(baseDir, file);
        const content = fs.readFileSync(fullPath, 'utf8');
        const ast = parse(content, { sourcefile: file });
        // @ts-ignore
        ast.version = currentVersion;
        fs.writeFileSync(`${fullPath}.json`, JSON.stringify(ast, null, 2), 'utf8');
    }
}

function shouldRefresh(): boolean {
    return process.argv.includes('--refresh') || process.argv.includes('-r');
}

if (!shouldRefresh()) {
    describe('PHP grouped imports', () => {
        before(init);

        function imports(source: string) {
            const ast = parse('<?php ' + source) as any;
            return ast.body.map((stmt: any) => {
                assert.strictEqual(stmt.type, 'ExpressionStatement', 'expected import statement');
                const expr = stmt.expression;
                assert.strictEqual(expr.type, 'ImportExpression');
                return [expr.from.value, expr.local?.name];
            });
        }

        it('matches separate imports in source order', () => {
            assert.deepStrictEqual(
                imports('use A\\{B as X, function f as fnX, const V as V2};'),
                imports('use A\\B as X; use function A\\f as fnX; use const A\\V as V2;')
            );
        });

        it('keeps nested names and ignores comments around aliases', () => {
            const source = 'use /*a*/ Foo\\Bar /*b*/ \\{Baz\\Thing as /*c*/ Thing, Item, function /*d*/ run as go};';
            assert.deepStrictEqual(imports(source), [
                ['Foo\\Bar\\Baz\\Thing', 'Thing'], ['Foo\\Bar\\Item', undefined], ['Foo\\Bar\\run', 'go']
            ]);
            const ast = parse('<?php ' + source) as any;
            const first = ast.body[0].expression;
            assert.strictEqual(first.loc.start.column, source.indexOf('Baz') + 7);
            assert.strictEqual(first.local.loc.start.column, source.lastIndexOf('Thing') + 7);
        });

        it('handles single members and group-wide kinds', () => {
            assert.deepStrictEqual(imports('use const A\\{V}; use function B\\{f, g as h};'), [
                ['A\\V', undefined], ['B\\f', undefined], ['B\\g', 'h']
            ]);
        });

        it('skips missing names after a trailing comma', () => {
            assert.deepStrictEqual(imports('use Foo\\Bar\\{Baz\\Thing as Alias, Item,};'), [
                ['Foo\\Bar\\Baz\\Thing', 'Alias'], ['Foo\\Bar\\Item', undefined]
            ]);
        });
    });
}

if (shouldRefresh()) {
    init().then(() => {
        refreshUastJson();
        process.exit(0);
    });
} else {

describe('benchmark for php', () => {
    const baseDir = path.join(__dirname, 'benchmark', 'base');
    const phpFiles = fastGlob.sync('*.php', { cwd: baseDir });
    const currentVersion = getCurrentVersion();

    before(async () => {
        await init();
    });

    for (const phpFile of phpFiles) {
        it(phpFile, () => {
            const fullPath = path.join(baseDir, phpFile);
            const content = fs.readFileSync(fullPath, 'utf8');
            const actual = parse(content, { sourcefile: phpFile });
            const expected = JSON.parse(fs.readFileSync(`${fullPath}.json`, 'utf8'));

            const actualStr = JSON.stringify(normalizeAst(actual, phpFile, currentVersion), null, 2);
            const expectedStr = JSON.stringify(normalizeAst(expected, phpFile, currentVersion), null, 2);

            assert.strictEqual(actualStr, expectedStr, `UAST mismatch in ${phpFile}`);
        });
    }
});

} // end else (not refresh)
