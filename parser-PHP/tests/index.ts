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
    describe('double-quoted strings', () => {
        function parseString(source: string) {
            const tree = parse('<?php return ' + source + ';', { sourcefile: 'example.php' });
            assert.ok(tree.type === 'CompileUnit');
            const stmt = tree.body[0];
            assert.ok(stmt.type === 'ReturnStatement' && stmt.argument);
            return stmt.argument;
        }

        for (const [source, value] of [
            ['"\\n"', '\n'],
            ['"\\t"', '\t'],
            ['"\\r"', '\r'],
            ['"\\v"', '\v'],
            ['"\\e"', '\x1b'],
            ['"\\f"', '\f'],
            ['"\\\\"', '\\'],
            ['"\\""', '"'],
            ['"\\$"', '$'],
            ['"\\q"', '\\q'],
            ['"plain"', 'plain'],
            ['""', ''],
            ["'\\n'", '\\n'],
        ]) {
            it(source, () => {
                const expr = parseString(source);
                assert.ok(expr.type === 'Literal', 'Expected a Literal, got ' + expr.type);
                assert.strictEqual(expr.value, value);
            });
        }

        for (const [source, expected] of [['"\\$name"', '$name'], ['"\\\\n"', '\\n']]) {
            it(source, () => {
                const expr = parseString(source);
                assert.ok(expr.type === 'BinaryExpression' && expr.operator === '+');
                assert.ok(expr.left.type === 'Literal' && expr.right.type === 'Literal', 'Expected two literals');
                assert.strictEqual(String(expr.left.value) + expr.right.value, expected);
            });
        }

        it('preserves interpolation order and source ranges', () => {
            const expr = parseString('"\\n$name\\t"');
            assert.ok(expr.type === 'BinaryExpression' && expr.left.type === 'BinaryExpression');
            const { left, right: variable } = expr.left;
            assert.ok(left.type === 'Literal' && expr.right.type === 'Literal', 'Expected escaped literals');
            assert.ok(variable.type === 'Identifier');
            assert.deepStrictEqual([left.value, variable.name, expr.right.value], ['\n', 'name', '\t']);
            const ranges = [left, variable, expr.right].map(n => [n.loc.start.column, n.loc.end.column]);
            assert.deepStrictEqual(ranges, [[15, 17], [17, 22], [22, 24]]);
        });
    });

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
