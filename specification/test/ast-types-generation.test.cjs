const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const path = require('node:path')
const test = require('node:test')

// Run after npm run build, before overwriting the checked-in declarations.
test('regenerating AST types preserves the published declarations', async () => {
  const { default: generate } = await import('../scripts/generators/ast-types.js')
  const { default: format } = await import('../scripts/utils/formatCode.js')
  const file = path.resolve(__dirname, '../src/ast-types/generated/index.ts')
  const expected = readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
  const actual = format(generate(), path.relative(process.cwd(), file))
  assert.equal(actual, expected)
})
