import 'mocha'
import { assert } from 'chai'
import { parse } from '../parser'

function constructorOf(source: string) {
    const unit: any = parse(source, { sourcefile: 'Demo.java' })
    const record = unit.body[0]
    const constructors = record.body.filter(member => member._meta?.isConstructor)
    assert.lengthOf(constructors, 1)
    return constructors[0]
}

describe('Java compact record constructors', function () {
    it('applies parameter normalization before the implicit field assignment', function () {
        const ctor = constructorOf('record Label(String text) { Label { text = text.trim(); } }')
        assert.equal(ctor.parameters[0].id.name, 'text')
        const [block, field] = ctor.body.body
        assert.equal(block.type, 'ScopedStatement')
        assert.equal(block.body[0].left.name, 'text')
        assert.equal(block.body[0].right.callee.property.name, 'trim')
        assert.equal(field.left.object.type, 'ThisExpression')
        assert.equal(field.left.property.name, 'text')
        assert.equal(field.right.name, 'text')
    })

    it('preserves validation, statement order and component order', function () {
        const ctor = constructorOf(`record Point(int x, int y) {
            Point {
                if (x < 0) throw new IllegalArgumentException();
                y = x + y;
            }
            int sum() { return x + y; }
        }`)
        const [block, first, second] = ctor.body.body
        assert.equal(block.body[0].consequent.type, 'ThrowStatement')
        assert.equal(block.body[1].left.name, 'y')
        assert.equal(first.left.property.name, 'x')
        assert.equal(second.left.property.name, 'y')
    })

    it('retains the block even when there are no components', function () {
        const ctor = constructorOf('record Empty() { Empty { ping(); } static void ping() {} }')
        assert.lengthOf(ctor.parameters, 0)
        assert.equal(ctor.body.body[0].body[0].callee.name, 'ping')
    })

    it('keeps the existing implicit constructor for a plain record', function () {
        const ctor = constructorOf('record Single(int value) {}')
        assert.lengthOf(ctor.body.body, 1)
        assert.equal(ctor.body.body[0].left.property.name, 'value')
    })
})
