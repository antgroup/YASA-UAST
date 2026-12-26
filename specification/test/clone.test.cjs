const assert = require('node:assert/strict')
const test = require('node:test')
const t = require('..')

function loc(start, end) {
  return { start: { line: 1, column: start }, end: { line: 1, column: end } }
}

for (const { method, deep, withoutLoc } of [
  { method: 'clone', deep: false, withoutLoc: false },
  { method: 'cloneDeep', deep: true, withoutLoc: false },
  { method: 'cloneWithoutLoc', deep: false, withoutLoc: true },
  { method: 'cloneDeepWithoutLoc', deep: true, withoutLoc: true },
]) {
  test(`${method} copies a compile unit`, () => {
    const id = t.identifier('value')
    const statement = t.returnStatement(id)
    const root = t.compileUnit(
      [statement],
      'javascript',
      null,
      'example.js',
      '0'
    )
    root.loc = loc(0, 14)
    statement.loc = loc(0, 13)
    id.loc = loc(7, 12)
    const before = structuredClone(root)

    const copy = t[method](root)
    const child = copy.body[0]
    assert.notEqual(copy, root)
    assert.equal(copy.uri, root.uri)
    assert.deepEqual(copy.loc, withoutLoc ? null : root.loc)

    if (deep) {
      assert.notEqual(
        copy.body,
        root.body,
        'deep clone must copy the body array'
      )
      assert.notEqual(child, statement)
      assert.notEqual(child.argument, id)
    } else {
      assert.equal(copy.body, root.body)
      assert.equal(child, statement)
      assert.equal(child.argument, id)
    }
    assert.deepEqual(child.loc, deep && withoutLoc ? null : statement.loc)
    assert.deepEqual(child.argument.loc, deep && withoutLoc ? null : id.loc)
    assert.equal(child.argument.name, 'value')

    copy.uri = 'copy.js'
    if (deep) child.argument.name = 'changed'
    assert.deepEqual(root, before)
  })
}
