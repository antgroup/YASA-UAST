import { strict as assert } from 'assert';
import { parse } from '../parser';

function returnExpression(expression: string) {
    const source = `class Check { boolean ok() { return ${expression}; } }`;
    const tree = JSON.parse(JSON.stringify(parse(source, { sourcefile: 'Check.java' })));
    return tree.body[0].body[0].body.body[0].argument;
}

describe('Java instanceof patterns', () => {
    it('evaluates the call once and binds the tested value only on success', () => {
        const expr = returnExpression('make() instanceof String s && !s.isEmpty()');
        const [cache, branch] = expr.left.expressions;
        assert.strictEqual(JSON.stringify(expr).split('"name":"make"').length - 1, 1, 'single evaluation');
        assert.strictEqual(cache.init.callee.name, 'make');
        assert.strictEqual(branch.test.operator, 'instanceof');
        assert.strictEqual(branch.test.left.name, cache.id.name);
        assert.strictEqual(branch.test.right.name, 'String');
        const [binding, result] = branch.consequent.expressions;
        assert.strictEqual(binding.id.name, 's');
        assert.strictEqual(binding.varType.id.name, 'String');
        assert.deepStrictEqual(binding.varType.id.loc.start, binding.varType.loc.start, 'binding type location');
        assert.deepStrictEqual(branch.test.right.loc.start, binding.varType.loc.start);
        assert.strictEqual(binding.init.name, cache.id.name);
        assert.strictEqual(result.value, 'true');
        assert.strictEqual(branch.alternative.type, 'Literal');
        assert.strictEqual(branch.alternative.value, 'false');
        assert.strictEqual(expr.right.argument.callee.object.name, 's');
    });

    it('keeps the tested type distinct from a binding even for null', () => {
        const [cache, branch] = returnExpression('null instanceof String s').expressions;
        assert.strictEqual(branch.type, 'ConditionalExpression', 'guarded binding');
        assert.strictEqual(cache.init.literalType, 'null');
        assert.strictEqual(branch.test.right.name, 'String');
        assert.strictEqual(branch.alternative.value, 'false');
    });

    it('leaves ordinary instanceof as a direct type check', () => {
        const expr = returnExpression('make() instanceof String');
        assert.strictEqual(expr.operator, 'instanceof');
        assert.strictEqual(expr.left.callee.name, 'make');
        assert.strictEqual(expr.right.name, 'String');
    });
});
