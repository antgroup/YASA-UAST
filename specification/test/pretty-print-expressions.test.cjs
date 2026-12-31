const assert = require('node:assert/strict')
const test = require('node:test')
const t = require('../dist')

const id = t.identifier('items')
const zero = t.literal(0, 'number')
const limit = t.literal(3, 'number')

test('keeps falsy literal values in a nested expression', () => {
  const call = t.callExpression(t.identifier('f'), [
    zero, t.literal(false, 'boolean'), t.literal(null, 'null'), t.literal('', 'string')
  ])
  assert.equal(t.prettyPrint(call), 'f(0,false,null,"")')
  assert.equal(t.prettyPrint(zero, 2), '  0')
})

test('string literals retain quotes, line breaks and backslashes', () => {
  const value = 'a"b\n\nc\\d'
  assert.equal(JSON.parse(t.prettyPrint(t.literal(value, 'string'))), value)
})

test('distinguishes an index from a named property', () => {
  const index = t.memberAccess(id, zero, true)
  assert.equal(t.prettyPrint(t.memberAccess(index, t.identifier('name'), false)), 'items[0].name')
  assert.equal(t.prettyPrint(t.memberAccess(id, t.literal('a.b', 'string'), true)), 'items["a.b"]')
})

test('uses brackets for literal keys even when computed is false or omitted', () => {
  assert.equal(t.prettyPrint(t.memberAccess(id, zero)), 'items[0]')
  assert.equal(t.prettyPrint(t.memberAccess(id, t.literal('a.b', 'string'), false)), 'items["a.b"]')
  const property = { type: 'Literal', literalType: 'STRING', value: '"primeNumbers"' }
  assert.equal(t.prettyPrint({ type: 'MemberAccess', object: id, property }), 'items["primeNumbers"]')
})

test('prints one pair of brackets for a slice, including Go-style omitted bounds', () => {
  const slice = t.sliceExpression(t.noop(), t.literal('3', 'number'))
  assert.equal(t.prettyPrint(t.memberAccess(id, slice, false)), 'items[:3]')
  assert.equal(t.prettyPrint(t.sliceExpression()), '[:]')
  assert.equal(t.prettyPrint(t.memberAccess(id, t.sliceExpression(zero, null, limit), true)), 'items[0::3]')
})

test('leaves Go token text unquoted for numeric slice bounds', () => {
  const bound = { type: 'Literal', literalType: 'INT', value: '3', _meta: {} }
  assert.equal(t.prettyPrint(t.sliceExpression(null, bound)), '[:3]')
})

test('prints throw with no stray closing brace', () => {
  assert.equal(t.prettyPrint(t.throwStatement(t.memberAccess(id, zero, true))), 'throw items[0]')
  assert.equal(t.prettyPrint(t.throwStatement()), 'throw')
})

test('accepts serialized nodes without metadata', () => {
  const node = Object.freeze({ type: 'Identifier', name: 'x' })
  assert.equal(t.prettyPrint(node), 'x')
})

test('renders a null Go property list like an empty list', () => {
  const node = { type: 'ObjectExpression', properties: null, _meta: {} }
  assert.equal(t.prettyPrint(node), t.prettyPrint({ ...node, properties: [] }))
})
