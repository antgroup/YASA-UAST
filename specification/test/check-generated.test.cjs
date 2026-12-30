const assert = require('node:assert/strict')
const { execFileSync, spawnSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')

test('check:generated uses real Gulp outputs without rewriting the checkout', async t => {
  const root = fs.realpathSync(path.resolve(__dirname, '..'))
  const dir = fs.mkdtempSync(path.join(root, '.test helpers-'))
  t.after(() => {
    if (path.dirname(fs.realpathSync(dir)) === root) {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
    }
  })
  const file = name => path.join(dir, name)
  for (const entry of ['src', 'scripts', 'Gulpfile.mjs', 'package.json', '.prettierrc']) {
    fs.cpSync(path.join(root, entry), file(entry), { recursive: true })
  }

  // Use the actual writer as the reference even on a checkout with stale files.
  execFileSync(process.execPath, [require.resolve('gulp/bin/gulp.js'), 'generate'], { cwd: dir })
  const ast = 'src/ast-types/generated/index.ts'
  const upper = 'src/builders/generated/uppercase.js'
  const sentinel = 'throw new Error("must not load cached dist")'
  fs.writeFileSync(file('dist/index.js'), sentinel)

  function check(expected) {
    const run = spawnSync(process.execPath, ['scripts/check-generated.mjs', '--json'], {
      cwd: dir, encoding: 'utf8', timeout: 60000,
    })
    assert.ifError(run.error)
    assert.equal(run.status, expected, run.stderr + run.stdout)
    assert.equal(fs.readFileSync(file('dist/index.js'), 'utf8'), sentinel)
    assert.deepEqual(fs.readdirSync(dir).filter(name => name.startsWith('.check-generated-')), [])
    return JSON.parse(run.stdout)
  }

  await t.test('CRLF and formatting alone pass', () => {
    const crlf = fs.readFileSync(file(ast), 'utf8').replace(/\r?\n/g, '\r\n')
    fs.writeFileSync(file(ast), crlf)
    fs.appendFileSync(file(upper), '\n\n')
    const { files, status } = check(0)
    assert.equal(status, 'ok')
    assert.equal(files.length, 6)
    assert.equal(files.find(row => row.path === ast).status, 'ok')
    assert.equal(files.find(row => row.path === upper).status, 'format-only')
    assert.equal(fs.readFileSync(file(ast), 'utf8'), crlf)
  })

  await t.test('reports all changed outputs and keeps local edits', () => {
    fs.appendFileSync(file(ast), '\nexport type Stale = string\n')
    fs.appendFileSync(file(upper), '\nexport const stale = 1\n')
    const { files, status } = check(1)
    assert.equal(status, 'drift')
    const changes = files.filter(row => row.status === 'changed')
    assert.deepEqual(changes.map(row => row.path).sort(), [ast, upper])
    assert.match(changes.find(row => row.path === ast).firstDifference.current, /Stale/)
    assert.match(fs.readFileSync(file(upper), 'utf8'), /stale = 1/)
  })

  await t.test('a generator that emits nothing cannot pass on stale copies', () => {
    fs.writeFileSync(file('Gulpfile.mjs'), `
      import gulp from 'gulp'
      gulp.task('build', async () => {})
      gulp.task('generate-type-helpers', async () => {})
    `)
    const report = check(2)
    assert.equal(report.status, 'error')
    assert.match(report.message, /ENOENT/)
  })

  await t.test('build errors are distinct from drift', () => {
    fs.writeFileSync(file('Gulpfile.mjs'), 'throw new Error("simulated build failure")')
    const report = check(2)
    assert.equal(report.status, 'error')
    assert.match(report.message, /simulated build failure/)
  })

  await t.test('lists missing inputs before attempting a build', () => {
    fs.unlinkSync(file(ast))
    fs.unlinkSync(file(upper))
    const { files, status } = check(1)
    assert.equal(status, 'drift')
    assert.deepEqual(files.map(row => row.path).sort(), [ast, upper])
    assert.ok(files.every(row => row.status === 'missing'))
    assert.equal(fs.existsSync(file(ast)), false)
  })
})
