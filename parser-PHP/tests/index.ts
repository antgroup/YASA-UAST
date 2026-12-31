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

    describe('for statements', () => {
        function loop(code: string) {
            const ast = parse('<?php\n' + code, { sourcefile: 'loop.php' }) as any;
            assert.strictEqual(ast.body[0].type, 'ForStatement');
            return ast.body[0];
        }

        it('keeps the condition and update after an omitted initializer', () => {
            const stmt = loop('for (; false; no()) { yes(); }');
            assert.strictEqual(stmt.init, null, 'expected an empty initializer');
            assert.strictEqual(stmt.test.value, false);
            assert.strictEqual(stmt.update.callee.name, 'no');
            assert.strictEqual(stmt.body.body[0].expression.callee.name, 'yes');
        });

        it('keeps the update after an omitted condition', () => {
            for (const init of ['start()', '']) {
                const stmt = loop('for (' + init + ';; step()) {}');
                assert.strictEqual(stmt.test, null, 'expected an empty condition');
                assert.strictEqual(stmt.init?.callee.name, init ? 'start' : undefined);
                assert.strictEqual(stmt.update.callee.name, 'step');
            }
        });

        it('preserves the same call with or without braces', () => {
            for (const body of ['run();', '{ run(); }']) {
                const code = 'for (start(); ok(); step()) ' + body;
                const stmt = loop(code);
                assert.deepStrictEqual([stmt.init, stmt.test, stmt.update].map(n => n.callee.name),
                    ['start', 'ok', 'step']);
                assert.strictEqual(stmt.body.body.length, 1, 'expected the loop body');
                const call = stmt.body.body[0].expression;
                assert.strictEqual(call.callee.name, 'run');
                assert.strictEqual(call.loc.start.column, code.indexOf('run') + 1);
            }
        });

        it('ignores comments in empty slots and before the body', () => {
            const stmt = loop('for (/*init*/; /*test*/ ok(); /*update*/) /*body*/ run();');
            assert.strictEqual(stmt.init, null, 'comment occupied the initializer');
            assert.strictEqual(stmt.test.callee.name, 'ok');
            assert.strictEqual(stmt.update, null);
            assert.strictEqual(stmt.body.body[0].expression.callee.name, 'run');
        });

        it('keeps comma-separated calls in their own clauses', () => {
            const stmt = loop('for (a(), /* gap */ b(), /* gap */ c(); d(), e(); f(), g()) {}');
            const names = (n: any): any => n.type === 'Sequence' ? n.expressions.map(names) : n.callee?.name;
            assert.deepStrictEqual([stmt.init, stmt.test, stmt.update].map(names),
                [['a', ['b', 'c']], ['d', 'e'], ['f', 'g']], 'expected ordered calls');
        });

        it('keeps every statement in a colon body in source order', () => {
            const code = 'for (a(); b(); c()): one(); /* gap */ two(); endfor;';
            const { body } = loop(code);
            assert.deepStrictEqual(body.body.map((s: any) => s.expression.callee.name),
                ['one', 'two'], 'expected both statements');
            assert.strictEqual(body.loc.start.column, code.indexOf('one') + 1);
            assert.strictEqual(body.loc.end.column, code.indexOf(' endfor') + 1);
            assert.deepStrictEqual(body._meta.loc, body.loc);
        });

        it('distinguishes a nested loop from an empty body', () => {
            const empty = loop('for (;;);');
            assert.deepStrictEqual([empty.init, empty.test, empty.update, empty.body.body], [null, null, null, []]);
            const nested = loop('for (;;) for (;;) break;').body.body[0];
            assert.strictEqual(nested.type, 'ForStatement');
            assert.strictEqual(nested.body.body[0].type, 'BreakStatement');
        });

        it('distinguishes a throw statement from a throw inside a call', () => {
            const head = 'for (a(); b(); c()) ';
            const bare = loop(head + 'throw new Exception();');
            assert.strictEqual(bare.body.body.length, 1, 'expected the throw statement');
            assert.strictEqual(bare.body.body[0].type, 'ThrowStatement');
            const nested = loop(head + 'run($ok ?? throw new Exception());');
            const right = nested.body.body[0].expression.arguments[0].right;
            assert.strictEqual(right.type, 'Sequence');
            assert.strictEqual(right.expressions[0].type, 'ThrowStatement');
        });

        it('preserves commented foreach bindings in an unbraced body', () => {
            const stmt = loop('for (a(); b(); c()) foreach ($xs as /*key*/ $k => /*value*/ &/*ref*/ $v) { run(); }');
            assert.strictEqual(stmt.body.body.length, 1, 'expected the nested foreach');
            const range = stmt.body.body[0];
            assert.strictEqual(range.key.id.name, 'k');
            assert.strictEqual(range.value.id.name, 'v');
            assert.strictEqual(range.value.id._meta.byref, true);
            assert.strictEqual(range.body.body[0].expression.callee.name, 'run');
        });

        it('keeps both globals when a comment precedes the first variable', () => {
            const stmt = loop('for (a(); b(); c()) global /*gap*/ $x, $y;');
            assert.deepStrictEqual(stmt.body.body.map((decl: any) => [decl.id.name, decl._meta.storage]),
                [['x', 'global'], ['y', 'global']], 'expected both globals');
        });
    });
});

} // end else (not refresh)
