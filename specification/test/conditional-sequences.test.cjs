const assert = require('node:assert/strict')
const test = require('node:test')
const t = require('..')

const call = name => t.callExpression(t.identifier(name), [])
const scope = {
  push() { assert.fail('conversion must not hoist declarations') },
  buildUndefinedNode() { assert.fail('no fallback needed') },
}

test('keeps the identity of a single expression and unwraps expression statements', () => {
  const value = call('read')
  const block = t.scopedStatement([t.expressionStatement(value)])
  assert.equal(t.toSequenceExpression([], scope), undefined)
  assert.equal(t.toSequenceExpression([value], scope), value)
  assert.equal(t.toSequenceExpression([block], scope), value)
})

test('keeps calls in their original order and in the selected branch', () => {
  const [before, check, first, second, fallback, after] =
    ['before', 'check', 'first', 'second', 'fallback', 'after'].map(call)
  const block = t.scopedStatement([t.expressionStatement(first), second])
  const branch = t.ifStatement(check, block, t.expressionStatement(fallback))
  const input = Object.freeze([before, branch, after])
  const result = t.toSequenceExpression(input, scope)
  assert.equal(result.type, 'Sequence')
  assert.equal(result.expressions.length, 3)
  assert.equal(result.expressions[0], before)
  assert.equal(result.expressions[2], after)
  const condition = result.expressions[1]
  assert.equal(condition.type, 'ConditionalExpression')
  assert.equal(condition.test, check)
  assert.equal(condition.consequent.type, 'Sequence')
  assert.deepEqual(condition.consequent.expressions, [first, second])
  assert.equal(condition.alternative, fallback)
  assert.equal(branch.consequent, block)
})

test('uses the supplied undefined expression for an absent else and empty paths', () => {
  const missing = t.unaryExpression('void', t.literal(0, 'number'))
  const local = { ...scope, buildUndefinedNode: () => missing }
  const inner = t.ifStatement(call('inner'), call('run'))
  const outer = t.ifStatement(call('outer'), t.scopedStatement([]), inner)
  const result = t.toSequenceExpression([outer], local)
  assert.equal(result.type, 'ConditionalExpression')
  assert.equal(result.consequent, missing)
  assert.equal(result.alternative.type, 'ConditionalExpression')
  assert.equal(result.alternative.consequent, inner.consequent)
  assert.equal(result.alternative.alternative, missing)
  assert.equal(t.toSequenceExpression([t.noop()], local), missing)
})

test('fails when the scope cannot provide an expression for the missing path', () => {
  const branch = t.ifStatement(call('check'), call('run'))
  assert.equal(t.toSequenceExpression([branch], {}), undefined)
  const invalid = { ...scope, buildUndefinedNode: () => t.returnStatement() }
  assert.equal(t.toSequenceExpression([branch], invalid), undefined)
})

test('unsupported control flow cancels the whole conversion, including nested branches', () => {
  const before = call('before')
  const after = call('after')
  for (const node of [
    t.returnStatement(), t.throwStatement(), t.breakStatement(), t.continueStatement(),
    t.yieldExpression(), t.switchStatement(call('key'), []),
  ]) {
    assert.equal(t.toSequenceExpression([before, node, after], scope), undefined, node.type)
    const block = t.scopedStatement([before, node])
    const branch = t.ifStatement(call('check'), after, block)
    assert.equal(t.toSequenceExpression([branch], scope), undefined, node.type)
  }
})

test('does not hoist declarations or erase a named scope', () => {
  const decl = t.variableDeclaration(t.identifier('x'), call('init'), false, t.dynamicType())
  const block = t.scopedStatement([call('run')], t.identifier('owner'))
  for (const node of [decl, t.expressionStatement(decl), t.sequence([decl]), block]) {
    assert.equal(t.toSequenceExpression([node], scope), undefined, node.type)
  }
})
