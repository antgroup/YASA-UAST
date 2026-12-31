import 'mocha'
import { assert } from 'chai'
import { parse } from '../parser'

function returnValue(expression: string) {
    const source = `class Demo { double run(int x) { return ${expression}; } }`
    const unit: any = parse(source, { sourcefile: 'Demo.java' })
    return unit.body[0].body[0].body.body[0].argument
}

describe('Java unary minus', function () {
    for (const token of ['42', '1_024', '010', '0b101', '0xFF', '9007199254740993L', '0.0', '1e3F', '0x1.fp3']) {
        it(`preserves -${token} as a numeric literal`, function () {
            const node = returnValue('-' + token)
            assert.equal(node.type, 'Literal')
            assert.equal(node.literalType, 'number')
            assert.strictEqual(node.value, '-' + token)
        })
    }

    it('handles nested signs without emitting a double minus', function () {
        assert.strictEqual(returnValue('-(-42)').value, '42')
    })

    it('keeps unary minus on character literals and identifiers', function () {
        const character = returnValue("-'A'")
        assert.equal(character.type, 'UnaryExpression')
        assert.equal(character.operator, '-')
        assert.isFalse(character.isSuffix)
        assert.strictEqual(character.argument.value, 'A')
        assert.equal(returnValue('-x').argument.name, 'x')
    })
})
