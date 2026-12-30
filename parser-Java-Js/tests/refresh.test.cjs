// Run from parser-Java-Js with node --test tests/refresh.test.cjs.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');

test('only explicit refresh rewrites selected JavaScript fixtures', (t) => {
  const root = path.resolve(__dirname, '..');
  // Keep the same relative import of ../src without modifying tracked fixtures.
  const work = fs.mkdtempSync(path.join(root, '.refresh-'));
  t.after(() => fs.rmSync(work, { recursive: true, force: true }));
  const entry = path.join(work, 'index.ts');
  // Include sibling modules imported by the Mocha entry point.
  for (const name of fs.readdirSync(__dirname)) {
    if (name.endsWith('.ts')) fs.copyFileSync(path.join(__dirname, name), path.join(work, name));
  }
  const base = path.join(work, 'benchmark', 'base');
  fs.mkdirSync(base, { recursive: true });
  for (const name of ['one', 'two']) {
    fs.writeFileSync(path.join(base, name + '.js'), 'const n = 1;\n');
    fs.writeFileSync(path.join(base, name + '.js.json'), '{}');
  }

  function run(expected, ...args) {
    const result = spawnSync(process.execPath, [require.resolve('mocha/bin/mocha'), entry, ...args],
      { cwd: root, encoding: 'utf8' });
    if (result.error) throw result.error;
    assert.equal(result.status, expected, result.stdout + result.stderr);
  }

  const read = name => fs.readFileSync(path.join(base, name + '.js.json'), 'utf8');
  run(2, '-r', 'ts-node/register/transpile-only');
  assert.equal(read('one'), '{}');
  assert.equal(read('two'), '{}');

  run(0, '--refresh', '--grep', 'one.js');
  assert.equal(JSON.parse(read('one')).loc.sourcefile, 'one.js');
  assert.equal(read('two'), '{}');

  run(0, '--refresh');
  assert.equal(JSON.parse(read('two')).loc.sourcefile, 'two.js');
  run(0);
});
