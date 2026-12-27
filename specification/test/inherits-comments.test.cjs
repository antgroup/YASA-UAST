const assert = require('node:assert/strict')
const test = require('node:test')
const t = require('..')

function assertReferences(actual, expected, label) {
  assert.equal(actual.length, expected.length, `${label} count`)
  expected.forEach((comment, i) => {
    assert.equal(actual[i], comment, `${label} at index ${i}`)
  })
}

const keys = ['leadingComments', 'innerComments', 'trailingComments']

for (const key of keys) {
  test(`inheritsComments deduplicates ${key} by reference`, () => {
    const child = t.identifier('child')
    const parent = t.identifier('parent')
    const own = { type: 'CommentBlock', value: 'same' }
    const inherited = { ...own }
    const shared = { type: 'CommentLine', value: 'shared' }
    const last = { type: 'CommentLine', value: 'last' }
    const childInput = [own, shared, own]
    const parentInput = [inherited, shared, inherited, last]
    child[key] = childInput
    parent[key] = parentInput
    for (const other of keys) {
      if (other === key) continue
      child[other] = [shared]
      parent[other] = [shared]
    }

    for (let pass = 1; pass <= 2; pass++) {
      assert.equal(t.inheritsComments(child, parent), child)
      assertReferences(child[key], [own, shared, inherited, last], `${key} pass ${pass}`)
      assertReferences(childInput, [own, shared, own], 'original child comments')
      assert.equal(parent[key], parentInput)
      assertReferences(parentInput, [inherited, shared, inherited, last], 'parent comments')
      for (const other of keys) {
        if (other !== key) assertReferences(child[other], [shared], other)
      }
    }
  })
}
