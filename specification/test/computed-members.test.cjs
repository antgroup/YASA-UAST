const assert = require('node:assert/strict')
const test = require('node:test')
const t = require('../dist')

test('only bracket access reads the key as a variable', () => {
  const object = t.identifier('obj')
  const key = t.identifier('key')
  const dot = t.memberAccess(object, key)
  const bracket = t.memberAccess(object, key, true)
  assert.equal(t.isReferenced(object, dot), true)
  assert.equal(t.isReferenced(object, bracket), true)
  assert.equal(t.isReferenced(key, dot), false)
  assert.equal(t.isReferenced(key, bracket), true)
  assert.equal(t.isReferenced(t.identifier('key'), bracket), false)
})

test('a static pattern matches dot access and bracketed strings only', () => {
  const obj = t.identifier('obj')
  const key = t.identifier('key')
  const match = t.buildMatchMemberExpression('obj.key')
  assert.equal(match(t.memberAccess(obj, key, false)), true)
  assert.equal(match(t.memberAccess(obj, t.literal('key', 'string'), true)), true)
  assert.equal(match(t.memberAccess(obj, key, true)), false)
})

test('a dynamic key cannot match a static segment inside a chain', () => {
  const lookup = t.memberAccess(t.identifier('obj'), t.identifier('key'), true)
  const chain = t.memberAccess(lookup, t.identifier('value'))
  assert.equal(t.matchesPattern(chain, ['obj', 'key', 'value']), false)
  assert.equal(t.matchesPattern(chain, 'obj.key', true), false)
  assert.equal(t.matchesPattern(chain, 'obj.value'), false)
})

test('a partial match may end before a dynamic key', () => {
  const data = t.memberAccess(t.thisExpression(), t.identifier('data'))
  const lookup = t.memberAccess(data, t.identifier('key'), true)
  assert.equal(t.buildMatchMemberExpression('this.data', true)(lookup), true)
  assert.equal(t.matchesPattern(lookup, 'this.data'), false)
  assert.equal(t.matchesPattern(lookup, 'this.data.key', true), false)
})

test('computed this is distinct from a static property named this', () => {
  const member = t.memberAccess(t.identifier('obj'), t.thisExpression(), true)
  assert.equal(t.matchesPattern(member, 'obj.this'), false)
  assert.equal(t.matchesPattern(member, 'obj', true), true)
})
