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

    function unit(source: string): any {
        return parse('<?php ' + source, { sourcefile: 'example.php' });
    }

    describe('if alternatives', () => {
        for (const [style, source] of [
            ['braced', 'if ($a) { one(); } elseif ($b) { two(); } elseif ($c) { three(); } else { four(); }'],
            ['single statements', 'if ($a) one(); elseif ($b) two(); elseif ($c) three(); else four();'],
            ['colon blocks', 'if ($a): one(); elseif ($b): two(); elseif ($c): three(); else: four(); endif;'],
            ['nested else if', 'if ($a) one(); else if ($b) two(); elseif ($c) three(); else /* note */ four();'],
        ]) {
            it('keeps conditions and bodies in order for ' + style, () => {
                const callName = (body: any) => (body.body?.[0] ?? body).expression.callee.name;
                let branch = unit(source).body[0];
                for (const [condition, target] of [['a', 'one'], ['b', 'two'], ['c', 'three']]) {
                    assert.strictEqual(branch?.type, 'IfStatement');
                    assert.strictEqual(branch.test.name, condition);
                    assert.strictEqual(callName(branch.consequent), target);
                    branch = branch.alternative;
                }
                assert.strictEqual(callName(branch), 'four');
            });
        }

        it('keeps individual source ranges and does not fabricate a final else', () => {
            const first = unit('if ($a) a();\nelseif ($b) b();\nelseif ($c) c();').body[0];
            const second = first.alternative;
            const third = second.alternative;
            assert.deepStrictEqual([second.loc.start.line, third?.loc.start.line], [2, 3]);
            assert.strictEqual(third.loc.sourcefile, 'example.php');
            assert.ok(third.alternative == null);
        });

        it('binds a nested else to the nearest if', () => {
            const outer = unit('if ($a) a(); elseif ($b) if ($c) c(); else d(); else e();').body[0];
            const middle = outer.alternative;
            assert.strictEqual(middle.consequent.alternative.expression.callee.name, 'd');
            assert.strictEqual(middle.alternative.expression.callee.name, 'e');
        });

        it('keeps an empty elseif body distinct from a missing branch', () => {
            const first = unit('if ($a) a(); elseif (/*note*/ $b); else c();').body[0];
            assert.strictEqual(first.alternative.test.name, 'b');
            assert.strictEqual(first.alternative.consequent.type, 'Noop');
            assert.strictEqual(first.alternative.alternative.expression.callee.name, 'c');
        });
    });
});

} // end else (not refresh)
