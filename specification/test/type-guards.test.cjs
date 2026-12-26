const assert = require('node:assert/strict')
const test = require('node:test')
const t = require('..')

// The package exports isType as a two-argument type name comparison.
const guards = ['isCompileUnit', 'isStmt', 'isExpr', 'isDecl', 'isName']
const id = t.identifier('value')
const fn = t.functionDefinition(id, [], t.voidType(), t.scopedStatement([]), [])
const unit = t.compileUnit([fn], 'javascript', null, 'example.js', '0')

for (const [node, expected] of [
  [fn, ['isExpr', 'isDecl']],
  [id, ['isExpr', 'isName']],
  [t.classDefinition(id, [], []), ['isDecl']],
  [t.literal(1, 'number'), ['isExpr']],
  [t.returnStatement(id), ['isStmt']],
  [unit, ['isCompileUnit']],
  [t.voidType(), []],
]) {
  test(`type guards classify ${node.type}`, () => {
    for (const guard of guards) {
      assert.equal(
        t[guard](node),
        expected.includes(guard),
        `${guard}(${node.type})`
      )
    }
  })
}
