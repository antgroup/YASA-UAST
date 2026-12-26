const assert = require('node:assert/strict')
const test = require('node:test')
const t = require('..')

function unit(body) {
  return t.compileUnit(body, 'javascript', null, 'example.js', '0')
}

test('traverse reports the ancestor path on both entry and exit', () => {
  const left = t.returnStatement(t.identifier('left'))
  const right = t.returnStatement(t.identifier('right'))
  const root = unit([left, right])
  const before = structuredClone(root)
  const order = [root, left, left.argument, right, right.argument]
  const stack = []
  const seen = []

  function checkPath(node, ancestors, state) {
    assert.equal(state, seen)
    assert.equal(ancestors.length, stack.length)
    let current = root
    for (const { node: parent, key, index } of ancestors) {
      assert.equal(parent, current)
      current = index === undefined ? parent[key] : parent[key][index]
    }
    assert.equal(current, node)
  }

  const handlers = {
    enter(node, ancestors, state) {
      checkPath(node, ancestors, state)
      assert.equal(node, order[seen.length])
      seen.push(node)
      stack.push(node)
    },
    exit(node, ancestors, state) {
      assert.equal(stack.pop(), node)
      checkPath(node, ancestors, state)
    },
  }
  t.traverse(root, handlers, seen)
  assert.equal(stack.length, 0)
  assert.equal(seen.length, order.length)
  assert.deepEqual(root, before)
})

test('both traversals skip holes without renumbering later children', () => {
  const first = t.returnStatement(t.identifier('value'))
  const last = t.returnStatement()
  const root = unit([first, t.noop(), last])
  delete root.body[1]
  const before = structuredClone(root)
  const seen = []
  const indices = []
  t.traverse(root, (node, ancestors) => {
    seen.push(node)
    if (ancestors.length === 1) indices.push(ancestors[0].index)
  })
  assert.deepEqual(indices, [0, 2])
  assert.deepEqual(seen, [root, first, first.argument, last])

  const fast = []
  function visit(node, state) {
    assert.equal(state, fast)
    fast.push(node)
  }
  t.traverseFast(root, visit, fast)
  assert.equal(fast.length, seen.length)
  fast.forEach((node, i) => assert.equal(node, seen[i]))
  assert.deepEqual(root, before)
})
