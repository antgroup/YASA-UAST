import 'mocha'
import { assert } from 'chai'
import { parse } from '../parser'

function members(source: string): any[] {
    const unit: any = parse(source, { sourcefile: 'Demo.java' })
    return unit.body[0].body
}

describe('Java explicit interface method modifiers', () => {
    it('uses the same public, static and private flags as class methods', () => {
        const methods = '{ public static int value() { return 1; } private static void helper() {} }'
        const [value, helper] = members('interface Demo ' + methods)
        const [classValue, classHelper] = members('class Demo ' + methods)
        assert.deepEqual(value._meta.modifiers, classValue._meta.modifiers)
        assert.isTrue(value._meta.isPublic)
        assert.isTrue(value._meta.isStatic)
        assert.deepEqual(helper._meta.modifiers, classHelper._meta.modifiers)
        assert.isTrue(helper._meta.isPrivate)
        assert.isTrue(helper._meta.isStatic)
    })

    it('combines both grammar levels in source order for a generic default method', () => {
        const [echo, count] = members(
            'interface Demo { @Deprecated public default <T> T echo(T v) { return v; } ' +
            'default public int count() { return 1; } }')
        assert.deepEqual(echo._meta.modifiers, ['public', 'default'])
        assert.isTrue(echo._meta.isDefault)
        assert.isTrue(echo._meta.isPublic)
        assert.notProperty(echo._meta, 'is@Deprecated')
        assert.equal(echo.parameters[0].id.name, 'v')
        assert.deepEqual(count._meta.modifiers, ['default', 'public'])
    })

    it('distinguishes explicit abstract from an implicit bodyless declaration', () => {
        const [read, write] = members('interface Demo { public abstract int read(); void write(); }')
        assert.deepEqual(read._meta.modifiers, ['public', 'abstract'])
        assert.isTrue(read._meta.isAbstract)
        assert.deepEqual(read.modifiers, ['abstract'])
        assert.deepEqual(write.modifiers, ['abstract'])
        assert.notProperty(write._meta, 'modifiers')
        assert.notProperty(write._meta, 'isPublic')
        assert.notProperty(write._meta, 'isAbstract')
    })

    it('ignores empty declarations and keeps constants and nested classes separate', () => {
        const body = members('interface Demo { ; public static final int X = 1, Y = 2; ' +
            'public static class Inner {} private void local() {} ; }')
        assert.deepEqual(body.map(n => n.id.name), ['X', 'Y', 'Inner', 'local'])
        for (const member of body.slice(0, 3)) assert.notProperty(member._meta, 'modifiers')
        assert.deepEqual(body[3]._meta.modifiers, ['private'])
    })

    it('keeps class field modifiers on all declarators', () => {
        const [a, b] = members('class Demo { private static int a, b; }')
        for (const field of [a, b]) {
            assert.deepEqual(field._meta.modifiers, ['private', 'static'])
            assert.isTrue(field._meta.isPrivate)
            assert.isTrue(field._meta.isStatic)
        }
    })
})
