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

    describe('comments before operands', () => {
        function parseWithComments(code: string) {
            const source = '<?php ' + code;
            const plain = source.replace(/\/\*.*?\*\//g, (text) => ' '.repeat(text.length));
            const actual = parse(source, { sourcefile: 'test.php' });
            assert.deepStrictEqual(actual, parse(plain, { sourcefile: 'test.php' }), 'operand or location changed');
            return (actual as any).body;
        }

        it('keeps echo arguments in order across nested sequences', () => {
            const [one, many] = parseWithComments('echo /*a*/ ready(); echo first(), /*b*/ second(), /*c*/ last();');
            assert.deepStrictEqual(one.expression.arguments.map((arg: any) => arg.callee.name), ['ready']);
            const [first, rest] = many.expression.arguments[0].expressions;
            assert.deepStrictEqual([first, ...rest.expressions].map((arg) => arg.callee.name), ['first', 'second', 'last']);
        });

        it('keeps the print operand', () => {
            const [stmt] = parseWithComments('print /*a*/ /*b*/ ready();');
            assert.strictEqual(stmt.expression.arguments[0].callee.name, 'ready');
        });

        it('distinguishes bare yield, values, keyed values and yield from', () => {
            const [fn] = parseWithComments(
                'function gen() { yield /*a*/; yield /*b*/ one(); yield /*c*/ 2 => /*d*/ two(); yield from /*e*/ more(); }'
            );
            const [bare, ...values] = fn.body.body.map((stmt: any) => stmt.expression.argument);
            assert.strictEqual(bare, null);
            assert.deepStrictEqual(values.map((arg) => arg.callee.name), ['one', 'two', 'more']);
        });

        it('keeps case tests out of the body and preserves empty statements', () => {
            const [stmt] = parseWithComments(
                'switch ($x) { case /*a*/ first(): case /*b*/ second() /*c*/: /*d*/ ; hit(); break; default: miss(); }'
            );
            const [first, second, fallback] = stmt.cases;
            assert.strictEqual(first.test.callee.name, 'first');
            assert.deepStrictEqual(first.body.body, []);
            assert.strictEqual(second.test.callee.name, 'second');
            assert.deepStrictEqual(second.body.body.map((s: any) => s.type), ['Noop', 'ExpressionStatement', 'BreakStatement']);
            assert.strictEqual(second.body.body[1].expression.callee.name, 'hit');
            assert.strictEqual(fallback.test, null);
            assert.strictEqual(fallback.body.body[0].expression.callee.name, 'miss');
        });

        it('accepts throw as an operand', () => {
            const [stmt, nested] = parseWithComments(
                'echo /*a*/ throw new Exception(); print /*b*/ ($x ?? throw new Exception());'
            );
            const [arg] = stmt.expression.arguments;
            assert.strictEqual(arg.type, 'Sequence');
            assert.strictEqual(arg.expressions[0].type, 'ThrowStatement');
            assert.strictEqual(nested.expression.arguments[0].right.expressions[0].type, 'ThrowStatement');
        });
    });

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
