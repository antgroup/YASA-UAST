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
    describe('numeric literals', () => {
        const cases: [string, number][] = [
            ['0', 0],
            ['12', 12],
            ['1_234_567', 1234567],
            ['0_0', 0],
            ['012', 10],
            ['0_12', 10],
            ['0o12', 10],
            ['0O7_55', 493],
            ['0b10_11', 11],
            ['0x1_F', 31],
            ['1_000.5', 1000.5],
            ['1.2_5e+0_2', 125],
            ['012.5', 12.5],
            ['012e1', 120],
        ];

        for (const [source, expected] of cases) {
            it(source, () => {
                const tree = parse(`<?php ${source};`, { sourcefile: 'example.php' });
                assert.ok(tree.type === 'CompileUnit');
                const statement = tree.body[0];
                assert.ok(statement.type === 'ExpressionStatement');
                const literal = statement.expression;
                assert.ok(literal.type === 'Literal');
                assert.strictEqual(literal.literalType, 'number');
                assert.strictEqual(literal.value, expected);
                assert.deepStrictEqual(literal.loc, {
                    start: { line: 1, column: 7 },
                    end: { line: 1, column: 7 + source.length },
                    sourcefile: 'example.php',
                });
            });
        }

        const offsets: [string, string | number][] = [
            ['"$a[012]"', '012'],
            ['"$a[0_2]"', '0_2'],
            ['"$a[-012]"', '-012'],
            ['"$a[09]"', '09'],
            ['"$a[12]"', 12],
            ['"{$a[012]}"', 10],
            ['<<<TXT\n$a[0x1_F]\nTXT', '0x1_F'],
            ['<<<TXT\n{$a[0x1_F]}\nTXT', 31],
        ];

        for (const [source, expected] of offsets) {
            it(`offset in ${JSON.stringify(source)}`, () => {
                const tree = parse(`<?php\n${source};`);
                assert.ok(tree.type === 'CompileUnit');
                const statement = tree.body[0];
                assert.ok(statement.type === 'ExpressionStatement');
                const member = statement.expression;
                assert.ok(member.type === 'MemberAccess');
                const key = member.property;
                assert.ok(key.type === 'Literal', `expected Literal, got ${key.type}`);
                assert.strictEqual(key.value, expected);
                assert.strictEqual(key.literalType, typeof expected);
                const line = source.split('\n').find(part => part.includes('['))!;
                assert.strictEqual(key.loc?.start.column, line.indexOf('[') + 2);
                assert.strictEqual(key.loc?.end.column, line.indexOf(']') + 1);
            });
        }
    });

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
