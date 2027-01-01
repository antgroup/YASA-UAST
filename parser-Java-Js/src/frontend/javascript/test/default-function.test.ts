import { strict as assert } from 'assert';
import { parse } from '../parser';

function statements(source: string) {
    return JSON.parse(JSON.stringify(parse(source, { sourcefile: 'module.js' }))).body;
}

describe('Named default functions', () => {
    it('keeps a hoistable declaration and exports its local name once', () => {
        const body = statements('primary();\nexport default function primary() { return 9; }');
        assert.deepEqual(body.map((node: any) => node.type),
            ['ExpressionStatement', 'FunctionDefinition', 'ExportStatement'], 'module binding');
        const [call, fn, exported] = body;
        assert.equal(call.expression.callee.name, fn.id.name);
        assert.equal(fn.id.name, 'primary');
        assert.equal(fn.loc.start.line, 2);
        assert.equal(exported.argument.type, 'Identifier');
        assert.equal(exported.argument.name, fn.id.name);
        assert.equal(exported.alias.name, 'default');
    });

    it('preserves async and generator flags on the declaration', () => {
        const [fn] = statements('export default async function* stream() { yield 1; }');
        assert.equal(fn.type, 'FunctionDefinition', 'generator binding');
        assert.equal(fn.id.name, 'stream');
        assert.equal(fn._meta.async, true);
        assert.equal(fn._meta.generator, true);
    });

    it('keeps anonymous functions and expressions scoped to the default value', () => {
        for (const value of ['function () {}', '(function inner() {})', 'make()']) {
            const body = statements('export default ' + value + ';');
            assert.equal(body[0].type, 'ScopedStatement');
            const [tmp, exported] = body[0].body;
            assert.equal(tmp.init.type, value === 'make()' ? 'CallExpression' : 'FunctionDefinition');
            assert.equal(exported.argument.name, tmp.id.name);
            assert.equal(exported.alias.name, 'default');
        }
    });

    it('does not shift later destructuring into a user alias', () => {
        const body = statements('export default function fn(){} const {a: __tmp0__, b} = obj;');
        const [cache, alias, last] = body[body.length - 1].expressions;
        assert.notEqual(cache.id.name, alias.id.name, 'alias collision');
        assert.equal(last.init.object.name, cache.id.name);
    });

    it('keeps earlier temporaries distinct from the hoisted function', () => {
        const [decl] = statements('const {a, b} = obj; export default function __tmp0__() { return b; }');
        assert.notEqual(decl.expressions[0].id.name, '__tmp0__', 'function collision');
    });
});
