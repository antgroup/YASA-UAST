// Run after npm run build with node --test test/assignment-operators.test.cjs.
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const path = require('node:path')
const test = require('node:test')
const t = require('..')

for (const op of ['||=', '&&=', '??=']) {
  test(`assignmentExpression preserves ${op} and both operands`, () => {
    const left = t.memberAccess(t.identifier('state'), t.identifier('value'), false)
    const right = t.callExpression(t.identifier('fallback'), [])
    const node = t.assignmentExpression(left, right, op)
    assert.equal(node.type, 'AssignmentExpression')
    assert.equal(node.operator, op)
    assert.equal(node.left, left)
    assert.equal(node.right, right)
  })
}

test('logical operators without = are not assignment operators', () => {
  const left = t.identifier('value')
  const right = t.literal(false, 'boolean')
  for (const op of ['||', '&&', '??']) {
    assert.throws(() => t.assignmentExpression(left, right, op), TypeError, op)
  }
})

test('the public TypeScript declarations match the logical assignment contract', () => {
  execFileSync(process.execPath, [
    require.resolve('typescript/bin/tsc'), '--noEmit', '--strict', '--skipLibCheck',
    '--target', 'es2019', '--module', 'commonjs',
    path.join(__dirname, 'assignment-operators.types.ts'),
  ], { stdio: 'inherit' })
})
