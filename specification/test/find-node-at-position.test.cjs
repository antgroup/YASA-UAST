const assert = require('node:assert/strict')
const test = require('node:test')
const t = require('../dist')

const point = (line, column, sourcefile) => ({ line, column, sourcefile })
function at(node, start, end, sourcefile) {
  node.loc = { start, end, sourcefile }
  return node
}

test('includes the start and excludes the end of a multiline range', () => {
  const root = at(t.identifier('x'), point(1, 4), point(3, 2))
  for (const p of [point(1, 4), point(2, 0), point(3, 1)]) {
    assert.equal(t.findNodeAtPosition(root, p), root)
  }
  for (const p of [point(1, 3), point(3, 2), point(4, 0)]) {
    assert.equal(t.findNodeAtPosition(root, p), undefined)
  }
})

test('finds a method name declared in a different file from its receiver', () => {
  const id = at(t.identifier('Title'), point(3, 15), point(3, 20), 'title.go')
  const method = at(t.functionDefinition(id, [], t.dynamicType(), t.scopedStatement([]), []),
    point(3, 1), point(3, 46), 'title.go')
  const owner = at(t.classDefinition(t.identifier('Book'), [method], []),
    point(9, 1), point(10, 1), 'book.go')
  const pos = point(3, 16, 'title.go')
  assert.equal(t.findNodeAtPosition(owner, pos), id)
  assert.equal(t.findNodeAtPosition(owner, pos, n => n.type === 'FunctionDefinition'), method)
  assert.equal(t.findNodeAtPosition(owner, point(3, 16, 'book.go')), undefined)
})

test('requires an exact sourcefile match only when specified', () => {
  const x = at(t.identifier('x'), point(1, 0), point(1, 1), 'a/file.js')
  const y = at(t.identifier('y'), point(1, 0), point(1, 1), 'b/file.js')
  const root = t.sequence([x, y])
  assert.equal(t.findNodeAtPosition(root, point(1, 0, 'b/file.js')), y)
  assert.equal(t.findNodeAtPosition(root, point(1, 0, 'file.js')), undefined)
  assert.equal(t.findNodeAtPosition(root, point(1, 0)), x)
})

test('ignores metadata and parent links while following sparse child lists', () => {
  const target = at(t.identifier('x'), point(2, 0), point(2, 1))
  const root = t.sequence([])
  root.expressions[3] = target
  target.parent = root
  target._meta.origin = at(t.identifier('other'), point(2, 0), point(2, 1))
  Object.freeze(root.expressions)
  assert.equal(t.findNodeAtPosition(Object.freeze(root), point(2, 0)), target)
  assert.equal(t.findNodeAtPosition(root, point(2, 0), () => false), undefined)
})

test('handles a shared subtree and a back edge without recursion', () => {
  const id = at(t.identifier('x'), point(1, 0), point(1, 1))
  const root = t.sequence([id, id])
  root.expressions.push(root)
  assert.equal(t.findNodeAtPosition(root, point(1, 0)), id)
})

test('looks through deep synthetic nodes without locations', () => {
  const id = at(t.identifier('x'), point(1, 0), point(1, 1))
  let root = id
  for (let i = 0; i < 20000; i++) root = { type: 'Sequence', expressions: [root] }
  assert.equal(t.findNodeAtPosition(root, point(1, 0)), id)
})
