const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')

test('rebuilding restored sources updates JS even when timestamps go backwards', t => {
  const root = fs.mkdtempSync(path.join(__dirname, '..', '.spec-build-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const source = path.join(root, 'src', 'example.ts')
  const output = path.join(root, 'dist', 'example.js')
  fs.mkdirSync(path.dirname(source))
  function build() {
    // Load the real task with its installed dependencies, but build only the fixture.
    execFileSync(process.execPath, ['--input-type=module', '-e', `
      import gulp from 'gulp'
      import './Gulpfile.mjs'
      process.chdir(process.argv[1])
      await gulp.task('build')()
    `, root], { cwd: path.resolve(__dirname, '..') })
  }

  fs.writeFileSync(source, 'export const value: number = 1')
  build()
  assert.match(fs.readFileSync(output, 'utf8'), /value = 1/)

  fs.writeFileSync(source, 'export const value: number = 2')
  fs.utimesSync(source, 1000000000, 1000000000)
  build()
  assert.match(fs.readFileSync(output, 'utf8'), /value = 2/)

  fs.utimesSync(output, 1100000000, 1100000000)
  const before = fs.statSync(output).mtimeMs
  build()
  assert.equal(fs.statSync(output).mtimeMs, before)
})
