const assert = require('node:assert');

// Only inspect the serialized snapshot on failure. Normalization may have
// removed undefined properties or converted sparse array entries to null.
function preview(value) {
  if (value === undefined) return '<missing>';
  if (Array.isArray(value)) return 'array(' + value.length + ')';
  if (value !== null && typeof value === 'object') return 'object';
  const text = JSON.stringify(value);
  return text.length > 100 ? text.slice(0, 97) + '...' : text;
}

function difference(expected, actual, pointer = '') {
  if (expected === actual) return null;
  const here = pointer ? JSON.stringify(pointer) : '<root>';
  if (!expected || !actual || typeof expected !== 'object' || typeof actual !== 'object' ||
      Array.isArray(expected) !== Array.isArray(actual)) {
    return here + ' (expected=' + preview(expected) + ', actual=' + preview(actual) + ')';
  }

  const keys = Object.keys(expected);
  const actualKeys = Object.keys(actual);
  for (const key of new Set([...keys, ...actualKeys])) {
    const next = pointer + '/' + key.replace(/~/g, '~0').replace(/\//g, '~1');
    const diff = difference(
      Object.hasOwn(expected, key) ? expected[key] : undefined,
      Object.hasOwn(actual, key) ? actual[key] : undefined,
      next
    );
    if (diff) return diff;
  }
  const orderChanged = keys.some((key, index) => actualKeys[index] !== key);
  return orderChanged ? here + ': object key order differs' : null;
}

function assertSnapshot(file, actual, expected) {
  if (actual === expected) return;
  const diff = difference(JSON.parse(expected), JSON.parse(actual));
  assert.strictEqual(actual, expected, 'UAST mismatch in ' + file + ' at ' + (diff || 'serialized text'));
}

module.exports = { assertSnapshot };
