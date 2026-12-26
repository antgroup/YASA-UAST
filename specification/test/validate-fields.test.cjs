const assert = require('node:assert/strict')
const test = require('node:test')
const t = require('..')

const id = t.identifier('item')
const ret = t.returnStatement(id)
const stmt = t.breakStatement()
const unit = t.compileUnit([ret], 'javascript', null, 'sample.js', '0')
const literal = t.literal(2, 'number')

for (const [node, key, valid, invalid] of [
  [id, 'name', ['next'], [42, null]],
  [ret, 'argument', [null, undefined, literal], [stmt]],
  [unit, 'body', [[], [id, stmt]], [ret, [unit, ret], [ret, unit]]],
  [unit, 'language', ['php'], ['not-a-language']],
  [literal, 'literalType', ['number', 'string'], ['text']],
]) {
  test(`validate ${node.type}.${key}`, () => {
    const before = structuredClone(node)
    for (const value of valid) {
      assert.doesNotThrow(() => t.validate(node, key, value))
      assert.deepEqual(node, before)
    }
    for (const value of invalid) {
      assert.throws(() => t.validate(node, key, value), TypeError, `invalid ${node.type}.${key}`)
      assert.deepEqual(node, before)
    }
  })
}
