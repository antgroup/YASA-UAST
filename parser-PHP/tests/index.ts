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

describe('PHP numeric string escapes', () => {
    before(init);

    function parseString(source: string) {
        const tree = parse('<?php return ' + source + ';', { sourcefile: 'example.php' });
        assert.ok(tree.type === 'CompileUnit');
        const stmt = tree.body[0];
        assert.ok(stmt.type === 'ReturnStatement' && stmt.argument);
        return stmt.argument;
    }

    function text(expr: ReturnType<typeof parseString>): string {
        if (expr.type === 'BinaryExpression' && expr.operator === '+') return text(expr.left) + text(expr.right);
        assert.ok(expr.type === 'Literal' && typeof expr.value === 'string', 'expected a string literal');
        return expr.value;
    }

    for (const [source, expected] of [
        ['"\\101\\x42\\u{43}"', 'ABC'],
        ['"\\0\\7\\x4g\\1234\\x414"', '\0\x07\x04gS4A4'],
        ['"\\u{1F680}\\u{000041}"', '🚀A'],
        ['"\\303\\xa9\\xE4\\270\\xAD"', 'é中'],
        ['"a\\Xc3\\xA9\\X4g"', 'aé\x04g'],
        ['"\\xef\\xbb\\xbf\\xef\\xbf\\xbd"', '\ufeff\ufffd'],
        ['"\\x5cn\\q\\xZ"', '\\n\\q\\xZ'],
        ['<<<END\n\\101\\x42\\u{43}\\n\\"\\\\\nEND', 'ABC\n\\"\\'],
        ["'\\101\\x42\\u{43}'", '\\101\\x42\\u{43}'],
        ["<<<'END'\n\\101\\x42\\u{43}\nEND", '\\101\\x42\\u{43}'],
    ]) {
        it(JSON.stringify(source), () => {
            assert.strictEqual(text(parseString(source)), expected, 'decoded string value');
        });
    }

    for (const source of ['"\\377"', '"\\xC3"', '"\\u{d800}"', '"\\u{110000}"']) {
        it('keeps ' + source + ' unresolved', () => {
            assert.strictEqual(parseString(source).type, 'Noop');
        });
    }

    it('preserves byte ranges and interpolation order', () => {
        const expr = parseString('"\\303\\xA9$name\\u{1F680}"');
        assert.ok(expr.type === 'BinaryExpression' && expr.left.type === 'BinaryExpression');
        const { left, right: variable } = expr.left;
        assert.ok(left.type === 'Literal' && variable.type === 'Identifier' && expr.right.type === 'Literal',
            'expected literals around the variable');
        assert.deepStrictEqual([left.value, variable.name, expr.right.value], ['é', 'name', '🚀']);
        const ranges = [left, variable, expr.right].map(n => [n.loc.start.column, n.loc.end.column]);
        assert.deepStrictEqual(ranges, [[15, 23], [23, 28], [28, 37]]);
    });

    it('retains line breaks between heredoc escapes and text', () => {
        const source = '<<<END\none\n\\101\nthree\nEND';
        assert.strictEqual(text(parseString(source)), 'one\nA\nthree', 'heredoc line breaks');
    });

    it('keeps blank lines and CRLF around braced interpolation', () => {
        const source = '<<<END\r\n\r\n\\u{41}\r\n{$name}\r\n\\x42\r\n\r\nEND';
        const parts: string[] = [];
        function collect(expr: ReturnType<typeof parseString>) {
            if (expr.type === 'BinaryExpression') {
                collect(expr.left);
                collect(expr.right);
            } else {
                parts.push(expr.type === 'Identifier' ? '$' + expr.name : text(expr));
            }
        }
        collect(parseString(source));
        assert.strictEqual(parts.join(''), '\r\nA\r\n$name\r\nB\r\n', 'heredoc interpolation lines');
    });

    it('strips indentation on a trailing blank heredoc line', () => {
        const source = '<<<END\n  \\101\n  \n  END';
        assert.strictEqual(text(parseString(source)), 'A\n', 'heredoc trailing blank line');
    });

    it('does not join bytes across a heredoc variable', () => {
        const expr = parseString('<<<END\n\\xc3$name\\xa9\nEND');
        assert.ok(expr.type === 'BinaryExpression' && expr.left.type === 'BinaryExpression');
        assert.deepStrictEqual([expr.left.left.type, expr.left.right.type, expr.right.type], ['Noop', 'Identifier', 'Noop']);
    });
});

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

} // end else (not refresh)
