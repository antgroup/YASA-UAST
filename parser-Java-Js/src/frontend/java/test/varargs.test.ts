import { strict as assert } from 'assert';
import { parse } from '../parser';

function parameter(declaration: string) {
    const source = 'class T { void accept(String tag, ' + declaration + ' values) {} }';
    const tree = parse(source, { sourcefile: 'T.java' });
    assert.ok(tree.type === 'CompileUnit');
    const cls = tree.body[0];
    assert.ok(cls.type === 'ClassDefinition');
    const method = cls.body[0];
    assert.ok(method.type === 'FunctionDefinition');
    assert.equal(method.parameters.length, 2);
    const [tag, values] = method.parameters;
    assert.ok(!tag._meta.rest && !tag.varType._meta.varargs);
    return values;
}

describe('Java varargs metadata', () => {
    it('marks a final variadic parameter', () => {
        const values = parameter('final int...');
        assert.equal(values._meta.rest, true);
        assert.equal(values.varType._meta.varargs, true, 'final varargs');
    });

    it('marks a variadic parameter with a declaration annotation', () => {
        const values = parameter('@Deprecated int...');
        assert.equal(values._meta.rest, true);
        assert.equal(values.varType._meta.varargs, true, 'annotated varargs');
    });

    it('recognizes annotations immediately before the ellipsis', () => {
        const values = parameter('final int @Mark ...');
        assert.equal(values._meta.rest, true);
        assert.equal(values.varType._meta.varargs, true, 'ellipsis annotation');
    });

    it('distinguishes plain varargs from fixed scalars and arrays', () => {
        const plain = parameter('int...');
        assert.equal(plain._meta.rest, true);
        assert.equal(plain.varType._meta.varargs, true);
        for (const declaration of ['final int', 'final int[]']) {
            const fixed = parameter(declaration);
            assert.ok(!fixed._meta.rest && !fixed.varType._meta.varargs);
        }
    });
});
