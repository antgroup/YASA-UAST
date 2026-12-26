const assert = require('node:assert/strict')
const test = require('node:test')
const t = require('..')

for (const type of ['leading', 'trailing', 'inner']) {
  const key = `${type}Comments`

  test(`addComments keeps shared ${type} inputs independent`, () => {
    const first = { type: 'CommentLine', value: 'first' }
    const next = { type: 'CommentBlock', value: 'next' }
    const input = [first]
    const a = t.identifier('a')
    const b = t.identifier('b')

    assert.equal(t.addComments(a, type, input), a)
    assert.equal(t.addComments(b, type, input), b)
    assert.equal(t.addComments(a, type, [next]), a)

    assert.deepEqual(input, [first], 'adding to a changed the input')
    assert.deepEqual(a[key], type === 'leading' ? [next, first] : [first, next])
    assert.equal(a[key][type === 'leading' ? 1 : 0], first)
    input.push(next)
    assert.deepEqual(b[key], [first], 'changing the input changed b')
    assert.equal(b[key][0], first)
  })

  test(`addComment works after a frozen empty ${type} input`, () => {
    const node = t.identifier('x')
    const input = Object.freeze([])
    t.addComments(node, type, input)
    assert.equal(t.addComment(node, type, 'note'), node)
    assert.deepEqual(node[key], [{ type: 'CommentBlock', value: 'note' }])
  })
}
