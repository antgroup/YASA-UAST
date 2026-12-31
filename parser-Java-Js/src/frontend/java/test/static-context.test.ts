import 'mocha'
import { assert } from 'chai'
import { parse } from '../parser'

function body(source: string): any[] {
    return parse(source, { sourcefile: 'Demo.java' }).body
}

function assertStatic(node: any) {
    assert.isTrue(node._meta.isStatic)
    assert.deepEqual(node._meta.modifiers, ['static'])
}

describe('Java static imports and initializers', () => {
    it('preserves a single static import without changing its binding', () => {
        const [member, ordinary] = body('import static java.lang.System.out; import java.util.List;')
        assert.equal(member.id.name, 'out')
        assert.equal(member.init.type, 'ImportExpression')
        assert.equal(member.init.from.value, 'java.lang.System')
        assertStatic(member.init)
        assert.isUndefined(ordinary.init._meta.isStatic)
    })

    it('distinguishes static and ordinary wildcard imports', () => {
        const [members, ordinary] = body('import static java.lang.Math.*; import java.util.*;')
        assert.equal(members.type, 'SpreadElement')
        assert.equal(members.argument.from.value, 'java.lang.Math')
        assertStatic(members.argument)
        assert.isUndefined(ordinary.argument._meta.isStatic)
    })

    it('keeps static and instance initializers separate in source order', () => {
        const [cls] = body('class Demo { static { init(); } { reset(); } static {} }')
        const [first, second, last] = cls.body
        assertStatic(first)
        assert.equal(first.body[0].callee.name, 'init')
        assert.equal(second.body[0].callee.name, 'reset')
        assert.isUndefined(second._meta.isStatic)
        assertStatic(last)
        assert.isEmpty(last.body)
    })
})
