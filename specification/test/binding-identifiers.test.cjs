const assert = require('node:assert/strict')
const test = require('node:test')
const t = require('../dist')

const decl = (id, init = null) => t.variableDeclaration(id, init, false, t.dynamicType())
const names = node => Object.keys(t.getBindingIdentifiers(node))

test('variable bindings exclude initializers and retain identifier identity', () => {
  const id = t.identifier('value')
  const init = t.identifier('source')
  const variable = decl(id, init)
  assert.deepEqual(names(variable), ['value'])
  assert.equal(t.getOuterBindingIdentifiers(variable).value, id)
  assert.equal(t.isBinding(id, variable), true)
  assert.equal(t.isBinding(init, variable), false)
})

test('Go tuple declarations bind both names without reading the initializer', () => {
  // value, ok := m["orange"] in parser-Go/examples/parallel_assignment.go
  const value = t.identifier('value')
  const ok = t.identifier('ok')
  const tuple = t.tupleExpression([value, ok])
  const init = t.memberAccess(t.identifier('m'), t.literal('orange', 'string'), true)
  const variable = decl(tuple, init)
  assert.deepEqual(names(variable), ['value', 'ok'])
  const outer = t.getOuterBindingIdentifiers(variable)
  assert.equal(outer.value, value)
  assert.equal(outer.ok, ok)
  assert.equal(t.isBinding(value, tuple, variable), true)
  assert.equal(t.isBinding(t.identifier('value'), tuple, variable), false)
  assert.equal(t.isBinding(value, tuple), false)
  assert.equal(t.isBinding(value, tuple, decl(t.identifier('copy'), tuple)), false)
  assert.deepEqual(names(tuple), [])
})

test('nested tuple targets preserve order and exclude member access operands', () => {
  const first = t.identifier('x')
  const second = t.identifier('x')
  const member = t.memberAccess(t.identifier('obj'), t.identifier('key'), true)
  const tuple = t.tupleExpression([t.tupleExpression([first]), member, second])
  const variable = decl(tuple)
  assert.deepEqual(names(variable), ['x'])
  const matches = t.getBindingIdentifiers(variable, true).x
  assert.equal(matches.length, 2)
  assert.equal(matches[0], first)
  assert.equal(matches[1], second)
  assert.equal(t.isBinding(member, tuple, variable), false)
})

test('outer bindings omit parameters and neither lookup descends into the body', () => {
  const id = t.identifier('run')
  const params = [decl(t.identifier('input'))]
  const body = t.scopedStatement([decl(t.identifier('local'))])
  const fn = t.functionDefinition(id, params, t.dynamicType(), body, [])
  assert.deepEqual(names(fn), ['run', 'input'])
  assert.deepEqual(Object.keys(t.getOuterBindingIdentifiers(fn)), ['run'])
  assert.equal(t.isBinding(id, fn), true)
  const anonymous = t.functionDefinition(null, params, t.dynamicType(), body, [])
  assert.deepEqual(names(anonymous), ['input'])
  assert.deepEqual(Object.keys(t.getOuterBindingIdentifiers(anonymous)), [])
})

test('duplicate parameter identifiers are returned in source order on request', () => {
  const first = t.identifier('x')
  const second = t.identifier('x')
  const fn = t.functionDefinition(null, [decl(first), decl(second)], t.dynamicType(), t.scopedStatement([]), [])
  const ids = t.getBindingIdentifiers(fn, true).x
  assert.equal(ids.length, 2)
  assert.equal(ids[0], first)
  assert.equal(ids[1], second)
  assert.equal(t.getBindingIdentifiers(fn).x, second)
})

test('exported classes bind their name but not members, parents or aliases', () => {
  const id = t.identifier('Child')
  const cls = t.classDefinition(id, [decl(t.identifier('field'))], [t.identifier('Base')])
  assert.deepEqual(names(cls), ['Child'])
  assert.equal(t.isBinding(id, cls), true)
  assert.deepEqual(names(t.exportStatement(cls, t.identifier('Alias'))), ['Child'])
  assert.deepEqual(names(t.exportStatement(id, t.identifier('Alias'))), [])
})

test('catch parameters include grouped declarations but exclude reads and the handler body', () => {
  const group = t.sequence([decl(t.identifier('second')), t.identifier('read')])
  const body = t.scopedStatement([decl(t.identifier('local'))])
  const handler = t.catchClause([decl(t.identifier('first')), group], body)
  assert.deepEqual(names(handler), ['first', 'second'])
  assert.deepEqual(names(t.catchClause([], body)), [])
})

test('a grouped catch binding precedes a later declaration of the same name', () => {
  const first = t.identifier('err')
  const second = t.identifier('err')
  const group = t.sequence([decl(first)])
  const handler = t.catchClause([group, decl(second)], t.scopedStatement([]))
  const ids = t.getBindingIdentifiers(handler, true).err
  assert.equal(ids[0], first)
  assert.equal(ids[1], second)
  assert.equal(t.getBindingIdentifiers(handler).err, second)
})

test('retains legacy variable declarators and catch param spellings', () => {
  const id = t.identifier('legacy')
  assert.deepEqual(names({ type: 'VariableDeclaration', declarations: [{ type: 'VariableDeclarator', id }] }), ['legacy'])
  assert.deepEqual(names({ type: 'CatchClause', param: id }), ['legacy'])
})
