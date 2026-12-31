const assert = require('node:assert/strict')
const test = require('node:test')
const t = require('..')

const id = t.identifier
const int = t.primitiveType(id('int'))
const text = t.primitiveType(id('string'))

test('distinguishes missing literal values in a snapshot from zero, false and null', () => {
  const size = { type: 'Literal', literalType: 'number' }
  const array = { type: 'ArrayType', element: int, size }
  assert.equal(t.formatType(array), '[?]int')
  assert.equal(t.formatType({ ...array, size: t.literal(0, 'number') }), '[0]int')

  const member = { type: 'MemberAccess', object: id('T'), computed: true }
  const label = property => t.formatType({ ...member, property })
  assert.equal(label({ type: 'Literal', literalType: 'string' }), 'T[?]')
  assert.equal(label(t.literal(false, 'boolean')), 'T[false]')
  assert.equal(label(t.literal(null, 'null')), 'T[null]')
  assert.equal(label(t.literal('', 'string')), 'T[""]')
})

test('formats qualified names and nested arguments from the public builders', () => {
  const scope = t.scopedType(id('java.util'), null)
  const list = t.scopedType(id('List'), scope, [int])
  const result = t.scopedType(id('Result'), null, [list, text])
  const decl = t.variableDeclaration(id('items'), null, false, result)
  assert.equal(t.formatType(decl.varType), 'Result<java.util.List<int>, string>')
  assert.equal(t.formatType(t.dynamicType()), 'dynamic')
  assert.equal(t.formatType(t.voidType()), 'void')
})

test('uses structural fields for Go collections and retains zero lengths', () => {
  // parser-Go/examples/arrayDecls.go uses Identifier leaves and Noop slice lengths.
  const slice = {
    type: 'ArrayType', id: id('ArrayType'), size: { type: 'Noop' }, element: id('int'),
  }
  const lookup = { type: 'MapType', id: id('MapType'), keyType: id('string'), valueType: slice }
  assert.equal(t.formatType(lookup), 'map[string][]int')
  const size = { type: 'Literal', literalType: 'INT', value: '2' }
  assert.equal(t.formatType({ ...slice, size }), '[2]int')
  const empty = t.arrayType(id('ArrayType'), int, null, t.literal(0, 'number'))
  assert.equal(t.formatType(empty), '[0]int')
})

test('uses Python primitive kinds and string IDs for generic annotations', () => {
  const number = { type: 'PrimitiveType', id: id('PrimitiveType'), kind: 'number' }
  const optional = { type: 'DynamicType', id: 'Optional', typeArguments: [number] }
  assert.equal(t.formatType(optional), 'Optional<number>')
  assert.equal(t.formatType(t.mapType(id('MapType'), text, optional)), 'map[string]Optional<number>')
})

test('formats Go package selectors and generic instantiations', () => {
  const base = t.memberAccess(id('pkg'), id('Pair'))
  const args = t.sequence([id('K'), id('V')])
  assert.equal(t.formatType(t.memberAccess(base, args, true)), 'pkg.Pair[K, V]')
})

test('distinguishes pointer and reference types and channel directions', () => {
  const pointer = t.pointerType(id('PointerType'), int)
  const receive = t.chanType(id('ChanType'), 'receive', pointer)
  assert.equal(t.formatType(receive), '<-chan *int')
  assert.equal(t.formatType(t.chanType(id('ChanType'), '', receive)), 'chan (<-chan *int)')
  assert.equal(t.formatType(t.chanType(id('ChanType'), 'send', text)), 'chan<- string')
  assert.equal(t.formatType({ ...pointer, kind: 'reference' }), '&int')
})

test('keeps parameter and result order and handles null Go slices', () => {
  const param = t.scopedType(id('T'), null)
  const fn = t.funcType(id('FuncType'), [param], [text, param], [param, int])
  assert.equal(t.formatType(fn), 'func[T](string, T) (T, int)')
  assert.equal(t.formatType({ ...fn, results: [param] }), 'func[T](string, T) T')
  assert.equal(t.formatType({ type: 'FuncType', typeParams: null, params: null, results: null }), 'func()')
  assert.equal(t.formatType(t.tupleType(id('TupleType'), [text, int])), '(string, int)')
})

test('marks only cyclic or missing parts and never mutates shared nodes', () => {
  const recursive = t.scopedType(id('Link'), null)
  recursive.typeArguments = Object.freeze([recursive])
  Object.freeze(recursive)
  const pair = t.scopedType(id('Pair'), null, [recursive, recursive])
  assert.equal(t.formatType(pair), 'Pair<Link<?>, Link<?>>')
  assert.equal(t.formatType({ type: 'PointerType', element: null }), '*?')
  assert.equal(t.formatType(undefined), '?')
})
