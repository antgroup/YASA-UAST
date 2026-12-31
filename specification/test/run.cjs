// npm test on Node.js 20+ runs test/*.test.cjs against the built UAST package.
// List files explicitly so discovery also works without shell glob expansion.
const { spawnSync } = require('node:child_process')
const { readdirSync } = require('node:fs')
const { join } = require('node:path')

const files = readdirSync(__dirname, { withFileTypes: true })
  .filter(file => file.isFile() && file.name.endsWith('.test.cjs'))
  .map(file => join(__dirname, file.name))
  .sort()

if (!files.length) throw new Error('No tests found matching test/*.test.cjs')

const result = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' })
if (result.error) throw result.error
process.exitCode = result.status ?? 1
