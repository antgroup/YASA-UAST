const assert = require('node:assert/strict')
const fs = require('node:fs')
const test = require('node:test')
const t = require('..')

function compare(a, b, expected) {
  assert.equal(t.isNodesEquivalent(a, b), expected, 'forward comparison')
  assert.equal(t.isNodesEquivalent(b, a), expected, 'reverse comparison')
}

const id = name => ({ type: 'Identifier', name })
const located = name => ({ ...id(name), loc: { start: { line: 1, column: 0 } } })
const klass = id => ({ type: 'ClassDefinition', id, body: [], supers: [] })
const fn = id => ({ type: 'FunctionDefinition', id })

test('compares independent copies of the class benchmark', () => {
  const file = require.resolve('../../parser-Java-Js/tests/benchmark/base/class.js.json')
  const read = () => JSON.parse(fs.readFileSync(file, 'utf8'))
  const a = read()
  const b = read()
  compare(a, b, true)
  b.body[1].id.name = 'Renamed'
  compare(a, b, false)
})

test('ignores independent locations on class identifiers', () => {
  compare(klass(located('C')), klass(located('C')), true)
})

test('ignores a location on just one class identifier', () => {
  compare(klass(located('C')), klass(id('C')), true)
})

test('compares function identifiers through their expression alias', () => {
  compare(fn(located('f')), fn(id('f')), true)
  compare(fn(id('f')), fn(id('g')), false)
})

test('compares imported nodes by their type and fields', () => {
  const imp = imported => ({ type: 'ImportExpression', imported })
  compare(imp(id('x')), imp(located('x')), true)
  compare(imp(id('x')), imp({ type: 'Literal', value: 'x' }), false)
})

test('preserves nulls, names and child array order and length', () => {
  compare(klass(null), klass(null), true)
  compare(klass(null), klass(id('C')), false)
  compare(klass(id('C')), klass(id('C')), true)
  compare(klass(id('C')), klass(id('D')), false)
  const unit = names => ({ type: 'CompileUnit', body: names.map(name => klass(id(name))) })
  compare(unit(['C', 'A', 'B']), unit(['A', 'B', 'C']), false)
  compare(unit(['C', 'A', 'B']), unit(['C', 'A']), false)
})

test('keeps shallow comparisons for non-node objects', () => {
  const literal = value => ({ type: 'Literal', value })
  compare(literal({ raw: 'a' }), literal({ raw: 'a' }), true)
  compare(literal({ raw: {} }), literal({ raw: {} }), false)
  compare(literal({ ...id('x'), tag: 1 }), literal({ ...id('x'), tag: 2 }), false)
  compare(klass({ type: 'Token', tag: 1 }), klass({ type: 'Token', tag: 2 }), false)
  compare(klass({ type: 'Noop', tag: 1 }), klass({ type: 'Noop', tag: 2 }), false)
})

test('distinguishes an untyped object from an identifier on either side', () => {
  compare(fn({}), fn(id('f')), false)
})

test('does not treat an alias name as a concrete node type', () => {
  compare(fn({ type: 'Expression', tag: 1 }), fn({ type: 'Expression', tag: 2 }), false)
})
