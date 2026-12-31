const test = require('node:test');
const assert = require('node:assert/strict');
const { assertSnapshot } = require('./snapshot.cjs');

function mismatch(expected, actual, message) {
  const before = JSON.stringify(expected);
  const after = JSON.stringify(actual);
  assert.throws(() => assertSnapshot('sample.js', after, before), error => {
    assert.equal(error.expected, before);
    assert.equal(error.actual, after);
    assert.match(error.message, message);
    return true;
  });
}

test('identical snapshots pass and nested pointers escape slash and tilde', () => {
  assertSnapshot('same', '[]', '[]');
  mismatch([{ 'a/b~c': 1 }], [{ 'a/b~c': 2 }], /"\/0\/a~1b~0c" .*expected=1, actual=2/);
});

test('missing entries differ from null, including inherited property names', () => {
  mismatch([null], [], /expected=null, actual=<missing>/);
  mismatch({}, { constructor: false }, /expected=<missing>, actual=false/);
  mismatch(null, {}, /<root> .*expected=null, actual=object/);
});

test('order-only changes still fail and long values are abbreviated', () => {
  mismatch({ a: 1, b: 2 }, { b: 2, a: 1 }, /object key order differs/);
  mismatch('x'.repeat(200), [], /x{96}\.\.\., actual=array\(0\)/);
});
