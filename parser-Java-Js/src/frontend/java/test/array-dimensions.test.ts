import 'mocha'
import { assert } from 'chai'
import { parse } from '../parser'

function members(source: string): any[] {
    const unit: any = parse(source, { sourcefile: 'Demo.java' })
    return unit.body[0].body
}

function assertArray(type: any, rank: number, name: string, base = 'PrimitiveType') {
    for (let i = 0; i < rank; i++) {
        assert.equal(type.type, 'ArrayType')
        assert.equal(type.id.name, name)
        type = type.element
    }
    assert.equal(type.type, base)
    assert.equal(type.id.name, name)
}

describe('Java declared array dimensions', () => {
    it('keeps the shared field type separate from each declarator suffix', () => {
        const [a, b, c, d, e] = members('class Demo { int a[][], b[], c; int[] d[], e; }')
        assertArray(a.varType, 2, 'int')
        assertArray(b.varType, 1, 'int')
        assertArray(c.varType, 0, 'int')
        assertArray(d.varType, 2, 'int')
        assertArray(e.varType, 1, 'int')
    })

    it('preserves multidimensional reference types and annotated dimensions', () => {
        const [matrix, annotated] = members(
            'class Demo { java.lang.String[][] matrix; int @Rows [] @Columns [] annotated; }')
        assertArray(matrix.varType, 2, 'java.lang.String', 'ScopedType')
        assertArray(annotated.varType, 2, 'int')
    })

    it('combines dimensions on return types, parameters and local variables', () => {
        const [method] = members(
            'class Demo { int[] f(byte[][] first, int second[])[] { short[] a[], b; return null; } }')
        assertArray(method.returnType, 2, 'int')
        assertArray(method.parameters[0].varType, 2, 'byte')
        assertArray(method.parameters[1].varType, 1, 'int')
        assertArray(method.body.body[0].varType, 2, 'short')
        assertArray(method.body.body[1].varType, 1, 'short')
    })

    it('handles interface constants and method suffixes', () => {
        const [a, b, method] = members('interface Demo { int[] A[] = {{1}}, B = {2}; String get()[][]; }')
        assertArray(a.varType, 2, 'int')
        assertArray(b.varType, 1, 'int')
        assertArray(method.returnType, 2, 'String', 'ScopedType')
    })

    it('preserves constructor varargs metadata without counting the ellipsis as brackets', () => {
        const [ctor] = members('class Demo { Demo(String[][]... values) {} }')
        const [param] = ctor.parameters
        assertArray(param.varType, 2, 'String', 'ScopedType')
        assert.isTrue(param._meta.rest)
        assert.isTrue(param.varType._meta.varargs)
    })
})
