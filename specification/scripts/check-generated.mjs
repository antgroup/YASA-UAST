import { execFileSync } from 'node:child_process'
import {
  cpSync, mkdtempSync, readFileSync, realpathSync, rmSync, unlinkSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { typeHelpers } from './type-helpers.js'

const root = realpathSync(fileURLToPath(new URL('../', import.meta.url)))
const targets = typeHelpers.map(({ directory, filename }) => directory + filename)
const args = process.argv.slice(2)
const json = args.includes('--json')

function read(dir, file) {
  return readFileSync(path.join(dir, file), 'utf8').replace(/\r\n/g, '\n')
}

function compare(file, current, generated, formatCode) {
  if (current === generated) return { path: file, status: 'ok' }
  const before = formatCode(current, file)
  const after = formatCode(generated, file)
  if (before === after) return { path: file, status: 'format-only' }
  const a = before.split('\n')
  const b = after.split('\n')
  let i = 0
  while (a[i] === b[i]) i++
  return {
    path: file,
    status: 'changed',
    firstDifference: { line: i + 1, current: a[i] ?? null, generated: b[i] ?? null },
  }
}

async function check() {
  const current = new Map()
  const missing = []
  for (const file of targets) {
    try {
      current.set(file, read(root, file))
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      missing.push({ path: file, status: 'missing' })
    }
  }
  // The generator imports the compiled helpers. Missing inputs prevent a clean build.
  if (missing.length) return missing

  const gulp = createRequire(import.meta.url).resolve('gulp/bin/gulp.js')
  const { default: formatCode } = await import('./utils/formatCode.js')
  // A sibling of src can resolve the same node_modules without copying or linking it.
  const work = mkdtempSync(path.join(root, '.check-generated-'))
  try {
    for (const entry of ['src', 'scripts', 'Gulpfile.mjs', 'package.json', '.prettierrc']) {
      cpSync(path.join(root, entry), path.join(work, entry), { recursive: true, dereference: true })
    }
    const run = task => execFileSync(process.execPath, [gulp, task], {
      cwd: work, encoding: 'utf8', stdio: 'pipe',
    })
    run('build')
    // A skipped write must not look like a match with a copied input.
    for (const file of targets) unlinkSync(path.join(work, file))
    run('generate-type-helpers')
    return targets.map(file => compare(file, current.get(file), read(work, file), formatCode))
  } finally {
    if (path.dirname(realpathSync(work)) === root) {
      rmSync(work, { recursive: true, force: true, maxRetries: 3 })
    }
  }
}

try {
  if (args.some(arg => arg !== '--json')) throw new Error('Usage: npm run check:generated -- [--json]')
  process.chdir(root)
  const files = await check()
  const failed = files.some(file => ['missing', 'changed'].includes(file.status))
  if (json) {
    console.log(JSON.stringify({ status: failed ? 'drift' : 'ok', files }))
  } else {
    for (const file of files) {
      console.log(file.status.padEnd(12) + file.path)
      const diff = file.firstDifference
      if (diff) {
        console.log(`  First difference after formatting (line ${diff.line})`)
        console.log(`  - ${diff.current ?? '<EOF>'}\n  + ${diff.generated ?? '<EOF>'}`)
      }
    }
    if (failed) console.error('Review the differences before running npm run generate.')
  }
  process.exitCode = failed ? 1 : 0
} catch (error) {
  const message = error.stderr?.trim() || error.stdout?.trim() || error.message
  if (json) console.log(JSON.stringify({ status: 'error', message }))
  else console.error(message)
  process.exitCode = 2
}
