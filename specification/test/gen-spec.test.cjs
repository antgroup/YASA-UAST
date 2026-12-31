const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const test = require('node:test')

const root = path.resolve(__dirname, '..')

test('gen-spec replaces the document only after successful generation', t => {
  // Keep the fixture under the package so it resolves the installed dependencies.
  const cwd = fs.mkdtempSync(path.join(root, 'gen-spec test-'))
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }))
  const copy = name => fs.cpSync(path.join(root, name), path.join(cwd, name), { recursive: true })
  copy('scripts')
  copy('package.json')
  const doc = path.join(cwd, 'specification.md')
  fs.writeFileSync(doc, 'previous specification')
  const generate = () => spawnSync('npm', ['run', 'gen-spec'], {
    cwd, encoding: 'utf8', shell: process.platform === 'win32'
  })

  const failed = generate()
  assert.equal(failed.error, undefined)
  assert.notEqual(failed.status, 0)
  assert.equal(fs.readFileSync(doc, 'utf8'), 'previous specification')

  copy('dist')
  const direct = spawnSync(process.execPath, ['scripts/generators/specification.js'], {
    cwd, encoding: 'utf8'
  })
  assert.equal(direct.status, 0, direct.stderr)
  assert.match(direct.stdout, /^# Specification of UAST/)
  assert.equal(fs.readFileSync(doc, 'utf8'), 'previous specification')

  const generated = generate()
  assert.equal(generated.status, 0, generated.stderr)
  assert.equal(fs.readFileSync(doc, 'utf8'), direct.stdout)
})
