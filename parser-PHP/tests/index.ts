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

    describe('destructuring slots', () => {
        function firstStatement(source: string) {
            const tree = parse('<?php ' + source, { sourcefile: 'example.php' });
            assert.ok(tree.type === 'CompileUnit');
            return tree.body[0];
        }

        function targets(pattern: string) {
            const stmt = firstStatement(pattern + ' = $row;');
            assert.ok(stmt.type === 'ExpressionStatement' && stmt.expression.type === 'AssignmentExpression');
            const lhs = stmt.expression.left;
            assert.ok(lhs.type === 'TupleExpression');
            return lhs.elements;
        }

        for (const [pattern, expected] of [
            ['[$a,,$z]', ['a', 'Noop', 'z']],
            ['[,$b]', ['Noop', 'b']],
            ['list($a,,,$d,)', ['a', 'Noop', 'Noop', 'd']],
            ['[$a,/* first *//* second */, $c]', ['a', 'Noop', 'c']],
            ['[$a, /* tail */]', ['a']],
            ['[$a,$b,]', ['a', 'b']],
            ['[$a,,]', ['a', 'Noop']],
        ] as const) {
            it('preserves positions for ' + pattern, () => {
                const slots = targets(pattern).map(e => e.type === 'Identifier' ? e.name : e.type);
                assert.deepStrictEqual(slots, expected);
            });
        }

        it('locates a skipped slot at its comma, not the intervening comment', () => {
            const [, hole, next] = targets('[$a, /* skip */\n  , $c]');
            assert.strictEqual(hole.type, 'Noop');
            assert.strictEqual(hole.loc?.sourcefile, 'example.php');
            assert.deepStrictEqual(hole.loc?.start, { line: 2, column: 3 });
            assert.deepStrictEqual(hole.loc?.end, { line: 2, column: 4 });
            assert.deepStrictEqual(next.loc?.start, { line: 2, column: 5 });
        });

        it('keeps nested slots and references in foreach', () => {
            const stmt = firstStatement('foreach ($rows as [,$a,[,$b],&$ref]) {}');
            assert.ok(stmt.type === 'RangeStatement' && stmt.value?.type === 'VariableDeclaration');
            assert.ok(stmt.value.id.type === 'TupleExpression');
            const [hole, a, inner, ref] = stmt.value.id.elements;
            assert.strictEqual(hole.type, 'Noop');
            assert.ok(a.type === 'Identifier' && a.name === 'a');
            assert.ok(inner.type === 'TupleExpression');
            const [nestedHole, b] = inner.elements;
            assert.strictEqual(nestedHole.type, 'Noop');
            assert.ok(b.type === 'Identifier' && b.name === 'b');
            assert.ok(ref.type === 'Identifier' && ref.name === 'ref');
            assert.strictEqual(ref._meta.byref, true);
        });

        it('keeps the existing key and target order for keyed destructuring', () => {
            const items = targets('["id" => $x, "name" => $y,]');
            assert.deepStrictEqual(items.map(e => e.type), ['Literal', 'Identifier', 'Literal', 'Identifier']);
            const values = items.map(e => e.type === 'Literal' ? e.value : e.type === 'Identifier' && e.name);
            assert.deepStrictEqual(values, ['id', 'x', 'name', 'y']);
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
