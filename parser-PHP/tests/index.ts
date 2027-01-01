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
});

describe('PHP short echo tags', () => {
    before(async () => {
        await init();
    });

    function calls(source: string) {
        const { body } = parse(source, { sourcefile: 'template.php' }) as any;
        return body.filter((stmt: any) => stmt.type !== 'Noop').map((stmt: any) => stmt.expression);
    }

    it('wraps the operand once and preserves its location after comments', () => {
        const outputs = calls('<?= /*c*/ ready() ?>');
        assert.strictEqual(outputs.length, 1);
        const [short] = outputs;
        const [long] = calls('<?php echo ready(); ?>');
        const [plain] = calls('<?php ready(); ?>');
        assert.strictEqual(short.callee.name, 'echo', 'missing short echo');
        assert.strictEqual(long.callee.name, 'echo');
        assert.strictEqual(plain.callee.name, 'ready');
        assert.deepStrictEqual(short.arguments.map((arg: any) => arg.callee.name), ['ready']);
        assert.deepStrictEqual(short.arguments[0].loc, {
            start: { line: 1, column: 11 }, end: { line: 1, column: 18 }, sourcefile: 'template.php',
        });
        assert.strictEqual(short.loc.start.column, 1);
        assert.strictEqual(long.loc.start.column, 7);
    });

    it('limits each tag to the first expression across HTML and PHP segments', () => {
        const result = calls('a<?=first(); nextCall(); ?>b<?=second()?><?php last(); ?>');
        assert.deepStrictEqual(result.map((call: any) => call.callee.name),
            ['echo', 'nextCall', 'echo', 'last'], 'unexpected output calls');
        assert.strictEqual(result[0].arguments[0].callee.name, 'first');
        assert.strictEqual(result[2].arguments[0].callee.name, 'second');
        assert.strictEqual(result[2].loc.start.column, 29);
    });
});

} // end else (not refresh)
