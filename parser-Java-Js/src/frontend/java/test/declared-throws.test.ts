import 'mocha'
import { assert } from 'chai'
import { parse } from '../parser'

function members(source: string): any[] {
    const unit: any = parse(source, { sourcefile: 'Demo.java' })
    return unit.body[0].body
}

function declaredNames(fn: any): string[] {
    return fn._meta.throws.map(ref => ref.name)
}

describe('Java declared exceptions', () => {
    it('keeps qualified names in source order with separate locations', () => {
        const [method] = members(
            'class Demo { int read(int offset) throws\n' +
            '    java.io.IOException,\n' +
            '    IllegalStateException { return offset; } }')
        assert.deepEqual(declaredNames(method), ['java.io.IOException', 'IllegalStateException'])
        const [first, second] = method._meta.throws
        assert.equal(first.type, 'Identifier')
        assert.equal(first.loc.sourcefile, 'Demo.java')
        assert.equal(first.loc.start.line, 2)
        assert.equal(first.loc.start.column, 5)
        assert.equal(second.loc.start.line, 3)
        assert.equal(method.parameters[0].id.name, 'offset')
        assert.equal(method.returnType.id.name, 'int')
    })

    it('stores exceptions on the declaring constructor only', () => {
        const [first, second] = members(
            'class Demo { Demo() throws java.io.IOException {} Demo(int value) {} }')
        assert.isTrue(first._meta.isConstructor)
        assert.deepEqual(declaredNames(first), ['java.io.IOException'])
        assert.notProperty(second._meta, 'throws')
    })

    it('preserves abstract and generic default interface declarations', () => {
        const [read, run] = members(
            'interface Demo { void read() throws Exception; default <E extends Exception> void run() throws E {} }')
        assert.deepEqual(declaredNames(read), ['Exception'])
        assert.include(read.modifiers, 'abstract')
        assert.deepEqual(declaredNames(run), ['E'])
        assert.equal(run.body.type, 'ScopedStatement')
    })

    it('does not infer a throws clause from throw statements', () => {
        const [first, second] = members(
            'class Demo { void f() throws Exception { throw new java.io.IOException(); } ' +
            'void g() { throw new IllegalArgumentException(); } }')
        assert.deepEqual(declaredNames(first), ['Exception'])
        assert.equal(first.body.body[0].type, 'ThrowStatement')
        assert.notProperty(second._meta, 'throws')
        assert.equal(second.body.body[0].type, 'ThrowStatement')
    })
})
