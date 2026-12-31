const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const { checkPackage } = require('./check-package.cjs')

function fixture(t) {
  // Resolve the existing specification dev environment, without installing anything.
  const dir = fs.mkdtempSync(path.resolve(__dirname, '../specification/pack test-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fs.mkdirSync(path.join(dir, 'lib'))
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
    name: 'fixture', version: '1.0.0', main: 'index.js', types: 'index.d.ts',
    scripts: { prepack: 'node -e "process.exit(1)"' }
  }))
  fs.writeFileSync(path.join(dir, 'index.js'), "require('./lib'); require('external')")
  fs.writeFileSync(path.join(dir, 'index.d.ts'), "export * from './lib/index.js'")
  fs.writeFileSync(path.join(dir, 'lib/index.js'), "require('../index'); require('./data.json')")
  fs.writeFileSync(path.join(dir, 'lib/index.d.ts'), "export * from '../index'")
  fs.writeFileSync(path.join(dir, 'lib/data.json'), '{}')
  return dir
}

test('checks each reachable file once and skips npm hooks', t => {
  const dir = fixture(t)
  assert.deepEqual(checkPackage(dir), { name: 'fixture', checked: 5, errors: [] })
  assert.equal(fs.readdirSync(dir).some(file => file.endsWith('.tgz')), false)
})

test('flags excluded dependencies even if they are present on disk', t => {
  const dir = fixture(t)
  fs.writeFileSync(path.join(dir, '.npmignore'), 'lib/data.json\nlib/index.d.ts\n')
  assert.deepEqual(checkPackage(dir).errors.sort(), [
    'index.d.ts -> ./lib/index.js missing from npm package',
    'lib/index.js -> ./data.json missing from npm package'
  ])
})

test('checks both entry points', t => {
  const dir = fixture(t)
  fs.unlinkSync(path.join(dir, 'index.d.ts'))
  fs.unlinkSync(path.join(dir, 'index.js'))
  assert.deepEqual(checkPackage(dir).errors, [
    'package.json main missing: index.js', 'package.json types missing: index.d.ts'
  ])
})
