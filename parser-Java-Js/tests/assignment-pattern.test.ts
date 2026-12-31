import { strict as assert } from 'assert';
import { parse } from '../src/frontend/javascript/parser';

function statement(source: string): any {
  return parse(source, { sourcefile: 'defaults.js', language: 'javascript' }).body[0];
}

function checkDefault(expr: any, name: string) {
  assert.equal(expr.type, 'ConditionalExpression');
  assert.equal(expr.test.type, 'BinaryExpression');
  assert.equal(expr.test.operator, '===');
  assert.equal(expr.test.left.name, name);
  assert.equal(expr.test.right.type, 'UnaryExpression');
  assert.equal(expr.test.right.operator, 'void');
  assert.equal(expr.test.right.isSuffix, false);
  assert.equal(expr.test.right.argument.value, 0);
  assert.equal(expr.alternative.name, name);
}

describe('JavaScript binding defaults', () => {
  it('uses a strict undefined check even when undefined is shadowed', () => {
    const fn = statement('function f(undefined, n = 42) { return n; }');
    const binding = fn.body.body[0];
    checkDefault(binding.init, fn.parameters[1].id.name);
    assert.equal(binding.init.consequent.value, 42);
  });

  for (const pattern of ['{ n = 42 }', '[n = 42]']) {
    it(`reads the value once for ${pattern}`, () => {
      const [, read, binding] = statement(`const ${pattern} = input;`).expressions;
      assert.equal(read.init.type, 'MemberAccess');
      assert.equal(binding.id.name, 'n');
      checkDefault(binding.init, read.id.name);
      assert.equal(binding.init.consequent.value, 42);
    });
  }

  it('shares one fallback result across nested bindings', () => {
    const [, read, selected, a, b] = statement('const { p: { a, b } = make() } = source;').expressions;
    checkDefault(selected.init, read.id.name);
    assert.equal(selected.init.consequent.callee.name, 'make');
    assert.equal(a.init.object.name, selected.id.name);
    assert.equal(b.init.object.name, selected.id.name);
  });
});
