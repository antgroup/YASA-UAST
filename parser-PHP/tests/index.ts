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

    describe('comments in argument, parameter and array lists', () => {
        // Compare the complete tree, including argument names and parameter metadata.
        function withoutLocations(source: string) {
            const tree = parse('<?php ' + source, { sourcefile: 'example.php' });
            return JSON.parse(JSON.stringify(tree, (key, value) => key === 'loc' ? undefined : value));
        }
        for (const [source, clean] of [
            ['f(/*a*/1, /*b*/2, /*c*/);', 'f(1, 2,);'],
            ['f(1, // note\n two: /*value*/ 2);', 'f(1, two: 2);'],
            ['$obj->f(1, /*gap*/ 2);', '$obj->f(1, 2);'],
            ['$obj?->f(/*gap*/ 1, b: /*value*/ 2);', '$obj?->f(1, b: 2);'],
            ['C::f(1, /*gap*/ .../*spread*/$xs);', 'C::f(1, ...$xs);'],
            ['new C(1, /*gap*/ 2);', 'new C(1, 2);'],
            ['new /*type*/ C(1);', 'new C(1);'],
            ['new class(1, /*gap*/ 2) {};', 'new class(1, 2) {};'],
            ['f((/*inner*/$x));', 'f(($x));'],
            ['$x = [&/*ref*/$value];', '$x = [&$value];'],
            ['function f(/*first*/ &$a, /*rest*/ ...$rest) {}', 'function f(&$a, ...$rest) {}'],
            ['class C { function __construct(public int $a, /*gap*/ private int $b) {} }',
             'class C { function __construct(public int $a, private int $b) {} }'],
            ['$f = function ($a, /*gap*/ $b = 2) {};', '$f = function ($a, $b = 2) {};'],
            ['$f = fn($a, /*gap*/ $b) => $a;', '$f = fn($a, $b) => $a;'],
            ['$x = [/*first*/1, /*gap*/2, /*trailing*/];', '$x = [1, 2,];'],
            ['$x = array("id" /*key*/ => /*value*/ f(), /*gap*/ "ok" => true);',
             '$x = array("id" => f(), "ok" => true);'],
            ['f(/*empty*/); function g(/*empty*/) {} $x = [/*empty*/];', 'f(); function g() {} $x = [];'],
        ]) {
            it('preserves ' + source.replace(/\n/g, ' '), () => {
                assert.deepStrictEqual(withoutLocations(source), withoutLocations(clean));
            });
        }

        it('keeps comment-like strings and the source location of a named argument value', () => {
            const tree = parse('<?php f("/*text*/", b: # note\n  42);', { sourcefile: 'example.php' });
            assert.ok(tree.type === 'CompileUnit');
            const stmt = tree.body[0];
            assert.ok(stmt.type === 'ExpressionStatement' && stmt.expression.type === 'CallExpression');
            const args = stmt.expression.arguments;
            assert.deepStrictEqual(args.map(arg => arg.type === 'Literal' && arg.value), ['/*text*/', 42]);
            assert.strictEqual(args[1]._meta.argumentName, 'b');
            assert.deepStrictEqual(args[1].loc?.start, { line: 2, column: 3 });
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
