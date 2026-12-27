const assert = require('node:assert/strict')
const path = require('node:path')
const test = require('node:test')
const ts = require('typescript')
const pkg = require('../package.json')

test('the built package exposes the JavaScript entry point', () => {
  assert.equal(require.resolve('..'), path.resolve(__dirname, '..', pkg.main))
  assert.equal(require('..').identifier('sample').name, 'sample')
})

test('TypeScript resolves the built declaration entry point', () => {
  const { resolvedModule } = ts.resolveModuleName('..', __filename, {
    moduleResolution: ts.ModuleResolutionKind.NodeJs,
  }, ts.sys)

  // A missing declaration can silently fall back to the source index.ts.
  assert.ok(resolvedModule)
  assert.equal(path.resolve(resolvedModule.resolvedFileName), path.resolve(__dirname, '..', pkg.types))
})
