const assert = require('node:assert/strict')
const uast = require('../dist')
for (const language of ['javascript', 'typescript', 'java', 'golang', 'python', 'php', 'kotlin']) {
  const unit = uast.compileUnit([], language, '1', 'Example.kt', '1')
  assert.equal(unit.language, language)
  assert.equal(unit.type, 'CompileUnit')
}
assert.throws(() => uast.compileUnit([], 'unknown', '1', 'Example.kt', '1'), /language/)
console.log('PASS Kotlin, six existing languages and invalid input')
