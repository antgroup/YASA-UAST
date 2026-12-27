const assert = require('node:assert/strict')
const test = require('node:test')
const t = require('..')

function metadata(type) {
  return {
    start: 0,
    end: 4,
    loc: { start: { line: 1, column: 0 }, end: { line: 1, column: 4 } },
    tokens: [{ value: type }],
    raw: '0',
    rawValue: 0,
    _meta: { qualifiedName: type },
    _flag: false,
  }
}

function comments(type) {
  return {
    comments: [{ value: type }],
    leadingComments: [{ value: 'before ' + type }],
    innerComments: [{ value: 'inside ' + type }],
    trailingComments: [{ value: 'after ' + type }],
  }
}

for (const method of ['removeProperties', 'removePropertiesDeep']) {
  for (const preserve of [false, true]) {
    test(`${method} ${preserve ? 'keeps' : 'removes'} comments`, () => {
      const id = t.identifier('item')
      const ret = t.returnStatement(id)
      const literal = t.literal(0, 'number')
      const body = [ret, literal]
      const root = t.compileUnit(body, 'javascript', null, 'sample.js', '0')
      const nodes = [root, ret, id, literal]
      const types = nodes.map(node => node.type)
      for (const node of nodes) {
        Object.assign(node, metadata(node.type), comments(node.type), { tag: node.type })
      }

      const deep = method === 'removePropertiesDeep'
      const result = t[method](root, preserve ? { preserveComments: true } : undefined)
      if (deep) assert.equal(result, root)
      assert.equal(root.body, body)
      assert.equal(body.length, 2)
      assert.equal(body[0], ret)
      assert.equal(body[1], literal)
      assert.equal(ret.argument, id)
      assert.equal(id.name, 'item')
      assert.equal(literal.value, 0)

      for (const [i, node] of nodes.entries()) {
        const type = types[i]
        assert.equal(node.type, type)
        assert.equal(node.tag, type)
        const clean = deep || node === root
        for (const [key, value] of Object.entries(metadata(type))) {
          assert.deepEqual(node[key], clean ? undefined : value, `${type}.${key}`)
        }
        for (const [key, value] of Object.entries(comments(type))) {
          assert.deepEqual(node[key], clean && !preserve ? undefined : value, `${type}.${key}`)
        }
      }
    })
  }
}
