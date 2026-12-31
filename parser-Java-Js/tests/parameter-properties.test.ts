import 'mocha'
import { assert } from 'chai'
import { parse } from '../src/frontend/javascript/parser'

function constructorOf(source: string) {
    const unit: any = parse(source, { sourcefile: 'demo.ts' })
    const cls = unit.body[0].type === 'ClassDefinition' ? unit.body[0] : unit.body[0].expression
    const ctor = cls.body.find(m => m._meta.isConstructor)
    const outer = ctor.body.body
    return { params: ctor.parameters, outer, body: outer[outer.length - 1].body }
}

function checkWrite(stmt: any, name: string) {
    const write = stmt.expression
    assert.equal(write.type, 'AssignmentExpression')
    assert.equal(write.left.object.type, 'ThisExpression')
    assert.equal(write.left.property.name, name)
    assert.equal(write.right.name, name)
    assert.equal(stmt.loc.sourcefile, 'demo.ts')
}

describe('TypeScript constructor parameter properties', function () {
    it('initializes only declared parameter properties in parameter order', () => {
        const { params, body } = constructorOf(
            'class Demo { constructor(public a: string, b: number, private readonly c: number) { use(b) } }')
        assert.equal(params[0]._meta.parameterProperty.accessibility, 'public')
        assert.isUndefined(params[1]._meta.parameterProperty)
        assert.isTrue(params[2]._meta.parameterProperty.readonly)
        assert.lengthOf(body, 3)
        checkWrite(body[0], 'a')
        checkWrite(body[1], 'c')
        assert.equal(body[2].expression.callee.name, 'use')
    })

    it('reads a defaulted binding after parameter initialization', () => {
        const { outer, body, params } = constructorOf('class Demo { constructor(readonly count = 3) {} }')
        assert.equal(outer[0].id.name, 'count')
        assert.equal(params[0]._meta.parameterProperty.name, 'count')
        checkWrite(body[0], 'count')
    })

    it('inserts writes after a direct super call in a class expression', () => {
        const { body } = constructorOf(
            '(class extends Base { constructor(protected x: number) { prepare(); super(); use(this.x) } })')
        assert.equal(body[0].expression.callee.name, 'prepare')
        assert.equal(body[1].expression.callee.type, 'SuperExpression')
        checkWrite(body[2], 'x')
        assert.equal(body[3].expression.callee.name, 'use')
    })

    it('does not insert an unconditional write before conditional super calls', () => {
        const { body, params } = constructorOf(
            'class Demo extends Base { constructor(public a: boolean) { if (a) super(1); else super(2) } }')
        assert.equal(params[0]._meta.parameterProperty.name, 'a')
        assert.lengthOf(body, 1)
        assert.equal(body[0].type, 'IfStatement')
    })

    it('retains the property location and override modifier', () => {
        const { body, params } = constructorOf(
            'class Demo extends Base { constructor(\n public override readonly name: string\n) { super() } }')
        assert.isTrue(params[0]._meta.parameterProperty.override)
        checkWrite(body[1], 'name')
        assert.equal(body[1].loc.start.line, 2)
    })

    it('leaves ordinary JavaScript constructors unchanged', () => {
        const { params, body } = constructorOf('class Demo { constructor(x) { this.x = x } }')
        assert.isUndefined(params[0]._meta.parameterProperty)
        assert.lengthOf(body, 1)
    })
})
