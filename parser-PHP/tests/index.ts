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

    before(async () => {
        await init();
    });
    describe('comments before expressions', () => {
        const cases = [
            'return /*note*/ 42;',
            'return /*note*/ getValue();',
            'return // note\n getValue();',
            'return /*a*/ /*b*/ getValue();',
            'return /*empty*/;',
            'return /*note*/ throw getError();',
            'throw /*note*/ $e ?? throw new Exception();',
            'while (/*test*/ $x ?? throw new Exception()) {}',
            '$x = $ok ? yes() : /*else*/ throw new Exception();',
            'throw /*note*/ new Exception();',
            'throw // note\n getError();',
            'throw /*a*/ /*b*/ new Exception();',
            'while (/*test*/ ready()) {}',
            'do {} while (/*test*/ ready());',
            'switch (/*key*/ getKey()) { case 1: break; }',
            '$x = $ok ? /*then*/ yes() : no();',
            '$x = $ok ? yes() : /*else*/ no();',
            '$x = value() ?: /*else*/ fallback();',
            '$x = value() ? /*empty*/ : fallback();',
            '$f = function () use (/*first*/ $a, /*ref*/ &$b, $c) {};',
        ];

        for (const source of cases) {
            it(source.replace('\n', '\\n'), () => {
                // Keep offsets identical so the comparison also checks source locations.
                const plain = source.replace(/\/\*.*?\*\/|\/\/[^\n]*/g, text => ' '.repeat(text.length));
                const opts = { sourcefile: 'example.php' };
                assert.deepStrictEqual(parse('<?php ' + source, opts), parse('<?php ' + plain, opts));
            });
        }

        it('keeps a nested throw and the following statement', () => {
            const tree = parse('<?php return /*note*/ $x ?? throw getError(); after();', { sourcefile: 'example.php' });
            assert.ok(tree.type === 'CompileUnit');
            const [ret, next] = tree.body;
            assert.ok(ret.type === 'ReturnStatement' && ret.argument?.type === 'BinaryExpression', 'missing coalesce');
            const right = ret.argument.right;
            assert.ok(right.type === 'Sequence' && right.expressions.length === 1);
            const stmt = right.expressions[0];
            assert.ok(stmt.type === 'ThrowStatement' && stmt.argument?.type === 'CallExpression');
            assert.ok(next.type === 'ExpressionStatement' && next.expression.type === 'CallExpression');
        });

        it('keeps a parenthesized throw as a standalone statement', () => {
            const tree = parse('<?php (throw getError());', { sourcefile: 'example.php' });
            assert.ok(tree.type === 'CompileUnit');
            assert.strictEqual(tree.body[0].type, 'ThrowStatement');
        });

        it('keeps a throw used as the entire arrow function body', () => {
            const tree = parse('<?php $f = fn() => (throw getError());', { sourcefile: 'example.php' });
            assert.ok(tree.type === 'CompileUnit');
            const stmt = tree.body[0];
            assert.ok(stmt.type === 'ExpressionStatement' && stmt.expression.type === 'AssignmentExpression');
            const fn = stmt.expression.right;
            assert.ok(fn.type === 'FunctionDefinition' && fn.body?.type === 'ThrowStatement');
        });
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
