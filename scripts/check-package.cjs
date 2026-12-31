// Check the npm file list, not the working tree, before releasing a built package.
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { posix } = path

function resolvePacked(files, parent, request) {
  const base = posix.join(posix.dirname(parent), request)
  const types = parent.endsWith('.d.ts')
  const extensions = types ? ['.d.ts', '.json'] : ['.js', '.json']
  const candidates = types && base.endsWith('.js') ? [base.slice(0, -3) + '.d.ts'] : [base]
  for (const ext of extensions) {
    candidates.push(base + ext, posix.join(base, 'index' + ext))
  }
  return candidates.find(file => files.has(file))
}

function checkPackage(dir) {
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'))
  const ts = require(require.resolve('typescript', { paths: [dir] }))
  const [manifest] = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
    cwd: dir, encoding: 'utf8', shell: process.platform === 'win32'
  }))
  const files = new Set(manifest.files.map(file => file.path))
  const errors = []
  const pending = new Set()
  for (const key of ['main', 'types']) {
    const entry = pkg[key] && posix.normalize(pkg[key])
    if (files.has(entry)) pending.add(entry)
    else errors.push('package.json ' + key + ' missing: ' + (entry || '<unset>'))
  }

  // Set iteration also visits newly added files and terminates on cyclic imports.
  for (const file of pending) {
    if (file.endsWith('.json')) continue
    const source = fs.readFileSync(path.join(dir, file), 'utf8')
    const { importedFiles } = ts.preProcessFile(source, true, true)
    for (const request of new Set(importedFiles.map(item => item.fileName))) {
      if (!request.startsWith('./') && !request.startsWith('../')) continue
      const target = resolvePacked(files, file, request)
      if (target) pending.add(target)
      else errors.push(file + ' -> ' + request + ' missing from npm package')
    }
  }
  return { name: pkg.name, checked: pending.size, errors }
}

if (require.main === module) {
  const packages = ['specification', 'parser-Java-Js', 'parser-PHP']
  const selected = process.argv.slice(2)
  if (selected.some(name => !packages.includes(name))) {
    console.error('Usage: node scripts/check-package.cjs [' + packages.join(' | ') + ']')
    process.exit(2)
  }
  for (const name of new Set(selected.length ? selected : packages)) {
    try {
      const result = checkPackage(path.resolve(__dirname, '..', name))
      console.log(result.name + ': checked ' + result.checked + ' reachable packed files')
      for (const error of result.errors) console.error(name + ': ' + error)
      if (result.errors.length && !process.exitCode) process.exitCode = 1
    } catch (error) {
      console.error(name + ': ' + error.message)
      process.exitCode = 2
    }
  }
}

module.exports = { checkPackage }
