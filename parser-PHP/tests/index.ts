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

    describe('syntax diagnostics', () => {
        it('reports recovery ranges without changing the AST', () => {
            const sourcefile = 'ranges.php';
            const input = '<?php\n$名 = "😀"; $x = ;\r\nf(1;';
            const reports: unknown[] = [];
            const actual = parse(input, {
                sourcefile,
                onDiagnostics: (items: unknown[], truncated: boolean) => reports.push({ items, truncated }),
            });
            assert.deepStrictEqual(actual, parse(input, { sourcefile }));
            assert.deepStrictEqual(reports, [{
                items: [
                    { kind: 'ERROR', sourcefile, start: { line: 2, column: 17 }, end: { line: 2, column: 18 } },
                    { kind: 'MISSING', sourcefile, start: { line: 3, column: 4 }, end: { line: 3, column: 4 } },
                ],
                truncated: false,
            }], 'expected both recovery ranges');
        });

        it('isolates consecutive parses and ignores syntax inside comments', () => {
            const counts: number[] = [];
            const opts = { onDiagnostics: (items: unknown[]) => counts.push(items.length) };
            parse('<?php if (true) { f(1; }', opts);
            parse('<?php /* f(1; */ f(1);', opts);
            assert.deepStrictEqual(counts, [1, 0], 'expected separate reports');
        });

        it('signals truncation only when another recovery node exists', () => {
            const reports: [number, boolean][] = [];
            for (const count of [100, 101]) {
                parse('<?php\n' + '$a = ;\n'.repeat(count), {
                    onDiagnostics: (items: unknown[], truncated: boolean) => reports.push([items.length, truncated]),
                });
            }
            assert.deepStrictEqual(reports, [[100, false], [100, true]], 'expected bounded reports');
        });

        it('propagates callback errors and remains usable', () => {
            assert.throws(() => parse('<?php f(1;', {
                onDiagnostics() { throw new Error('callback failed'); },
            }), /callback failed/);
            assert.strictEqual(parse('<?php f(1);').type, 'CompileUnit');
        });
    });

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
