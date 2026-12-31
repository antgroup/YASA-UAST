import 'mocha'
import { assert } from 'chai'
import { parse } from '../parser'

function owners(source: string): string[] {
    const unit: any = parse(source, { sourcefile: 'Example.java' })
    const names: string[] = []
    function visit(node: any) {
        if (node.type === 'ClassDefinition') node.body.forEach(visit)
        if (node.type === 'FunctionDefinition' && node.id.name === '_CTOR_') {
            assert.isTrue(node._meta.isConstructor)
            assert.equal(node.returnType.type, 'ScopedType')
            names.push(node.returnType.id.name)
        }
    }
    unit.body.forEach(visit)
    return names
}

describe('Java explicit constructor owners', () => {
    it('uses the enum name even without an enclosing class', () => {
        assert.deepEqual(owners('enum Season { FALL(1); Season(int code) {} }'), ['Season'])
    })

    it('keeps a record and a nested enum distinct from their enclosing class', () => {
        const names = owners(`class Outer {
            record Point(int x) { Point(int x) { this.x = x; } }
            enum Mode { A; Mode() {} }
            Outer() {}
        }`)
        assert.deepEqual(names, ['Outer.Point', 'Outer.Mode', 'Outer'])
    })

    it('retains interfaces and annotations in the enclosing type path', () => {
        const names = owners(`interface API { class Box<T> { Box(T value) {} } }
            @interface Note { class Item { Item() {} } }`)
        assert.deepEqual(names, ['API.Box', 'Note.Item'])
    })

    it('keeps package names separate and does not carry over a sibling scope', () => {
        const names = owners('package com.example; class A { class B { B(){} } A(){} } class C { C(){} }')
        assert.deepEqual(names, ['A.B', 'A', 'C'])
    })
})
