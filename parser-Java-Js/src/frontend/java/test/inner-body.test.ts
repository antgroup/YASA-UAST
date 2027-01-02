import { strict as assert } from 'assert';
import { parse } from '../parser';

function creation(expression: string) {
    const tree: any = parse('class Demo { Object result = ' + expression + '; }', { sourcefile: 'Demo.java' });
    return tree.body[0].body[0].init;
}

describe('Qualified anonymous classes', () => {
    it('keeps the receiver and arguments once and leaves the call inside the override', () => {
        const seq = creation('owner().new Item(arg(), 4) { @Override int value() { return bump(); } }');
        assert.equal(seq.type, 'Sequence', 'missing override');
        assert.equal(seq.expressions.length, 3);
        const [tmp, assignment, result] = seq.expressions;
        assert.equal(tmp.init.type, 'NewExpression');
        assert.equal(tmp.init.callee.object.callee.name, 'owner');
        assert.equal(tmp.init.callee.property.name, 'Item');
        assert.equal(tmp.init.arguments.length, 2);
        assert.equal(tmp.init.arguments[0].callee.name, 'arg');
        assert.equal(tmp.init.arguments[1].value, '4');
        assert.deepEqual(assignment.left.object, tmp.id);
        assert.equal(assignment.left.property.name, 'value');
        assert.equal(assignment.right.type, 'FunctionDefinition');
        assert.equal(assignment.right.body.body[0].argument.callee.name, 'bump');
        assert.deepEqual(result, tmp.id);
    });

    it('separates nested instances and excludes static initialization', () => {
        const seq = creation('d.new Item() { static int s = once(); int x = seed(); Object get() { return e.new Item() { void run() {} }; } }');
        assert.equal(seq.type, 'Sequence', 'missing members');
        const [tmp, field, method, result] = seq.expressions;
        assert.deepEqual(result, tmp.id);
        assert.equal(field.left.property.name, 'x');
        assert.equal(field.right.init.callee.name, 'seed');
        const inner = method.right.body.body[0].argument.expressions;
        assert.notEqual(inner[0].id.name, tmp.id.name);
        assert.deepEqual(inner[1].left.object, inner[0].id);
        assert.equal(inner[1].left.property.name, 'run');
        assert.deepEqual(inner[2], inner[0].id);
    });

    it('keeps plain and empty qualified creations unchanged', () => {
        for (const suffix of ['', ' {}']) {
            const node = creation('d.new Item(3)' + suffix);
            assert.equal(node.type, 'NewExpression');
            assert.equal(node.callee.object.name, 'd');
            assert.equal(node.arguments[0].value, '3');
        }
        assert.equal(creation('new Item() { void run() {} }').expressions[1].left.property.name, 'run');
    });
});
