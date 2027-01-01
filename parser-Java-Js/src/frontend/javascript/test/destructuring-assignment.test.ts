import { strict as assert } from 'assert';
import { parse } from '../parser';

function statements(source: string) {
    return JSON.parse(JSON.stringify(parse(source, { sourcefile: 'test.js' }))).body;
}

describe('JavaScript destructuring assignment', () => {
    it('returns the cached object even when the target looks like a temporary', () => {
        const [, result] = statements('let __tmp0__; const r = ({x: __tmp0__} = make());');
        const steps = result.init.expressions;
        assert.strictEqual(steps.length, 3, 'object result');
        const [cache, write, value] = steps;
        assert.strictEqual(cache.init.callee.name, 'make');
        assert.notStrictEqual(cache.id.name, '__tmp0__');
        assert.strictEqual(write.type, 'AssignmentExpression');
        assert.strictEqual(write.left.name, '__tmp0__');
        assert.strictEqual(write.right.object.name, cache.id.name);
        assert.strictEqual(write.right.property.name, 'x');
        assert.strictEqual(value.type, 'Identifier');
        assert.strictEqual(value.name, cache.id.name);
    });

    it('returns the original array after nested and member writes', () => {
        const [, result] = statements('let x; const r = ([{x}, , obj.y] = make());');
        const steps = result.init.expressions;
        assert.strictEqual(steps.length, 4, 'array result');
        const [cache, first, last, value] = steps;
        assert.strictEqual(cache.init.callee.name, 'make');
        assert.strictEqual(first.left.name, 'x');
        assert.strictEqual(first.right.object.object.name, cache.id.name);
        assert.strictEqual(first.right.object.property.name, '0');
        assert.strictEqual(first.right.property.name, 'x');
        assert.strictEqual(last.left.object.name, 'obj');
        assert.strictEqual(last.left.property.name, 'y');
        assert.strictEqual(last.right.object.name, cache.id.name);
        assert.strictEqual(last.right.property.name, '2');
        assert.strictEqual(value.name, cache.id.name);
    });

    it('writes existing targets and keeps the rest copy separate from the result', () => {
        const [, stmt] = statements('let x, rest; ({x, ...rest} = src);');
        const [cache, write, copy, remove, rest, value] = stmt.expression.expressions;
        assert.strictEqual(write.type, 'AssignmentExpression', 'existing target');
        assert.strictEqual(write.left.name, 'x');
        assert.strictEqual(copy.cloned, true);
        assert.notStrictEqual(copy.id.name, cache.id.name);
        assert.strictEqual(remove.argument.object.name, copy.id.name);
        assert.strictEqual(rest.left.name, 'rest');
        assert.strictEqual(rest.right.name, copy.id.name);
        assert.strictEqual(value.name, cache.id.name);
    });

    it('still declares bindings for a declaration', () => {
        const [decl] = statements('const {x} = src;');
        assert.strictEqual(decl.expressions.length, 2);
        const [cache, binding] = decl.expressions;
        assert.strictEqual(binding.type, 'VariableDeclaration');
        assert.strictEqual(binding.id.name, 'x');
        assert.strictEqual(binding.init.object.name, cache.id.name);
    });

    it('keeps a later declaration cache distinct from its alias after object rest', () => {
        const [, , decl] = statements('let rest; ({...rest} = src); const {a: __tmp2__, b} = obj;');
        const [cache, alias, last] = decl.expressions;
        assert.notStrictEqual(cache.id.name, alias.id.name, 'later cache collision');
        assert.strictEqual(alias.id.name, '__tmp2__');
        assert.strictEqual(last.init.object.name, cache.id.name);
    });
});
