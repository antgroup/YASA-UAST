#!/bin/bash
# Test the real runner's output hooks with deterministic events and no package installs.
set -eu
root=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
mkdir module
# Stop before the first real module. Fail closed if the entry point changes.
awk '/^#  specification$/ { found=1; exit } { print } END { if (!found) exit 1 }' "$root/test.sh" > runner.sh
cat >> runner.sh <<'EVENTS'
cd module
step 'module "A"'
pass 'built'
skip 'no Go'
if [ "$TEST_SCENARIO" = early ]; then
    step 'module B'
    fail $'line 1\npath\\file'
    exit 7
fi
exit 0
EVENTS

unset TEST_REPORT_JSON
TEST_SCENARIO=clean bash runner.sh > default.log
test ! -e report.json
export TEST_REPORT_JSON='result file.json'
TEST_SCENARIO=clean bash runner.sh > enabled.log
cmp default.log enabled.log
node - "$TEST_REPORT_JSON" <<'NODE'
const assert = require('node:assert/strict')
const report = JSON.parse(require('node:fs').readFileSync(process.argv[2], 'utf8'))
assert.equal(report.exitCode, 0)
assert.ok(Number.isInteger(report.durationSeconds) && report.durationSeconds >= 0)
assert.deepEqual(report.summary, { pass: 1, fail: 0, skip: 1 })
assert.deepEqual(report.checks, [
    { step: 'module "A"', status: 'pass', message: 'built' },
    { step: 'module "A"', status: 'skip', message: 'no Go' }
])
NODE

# An absolute path to the same file must replace the previous result, even on early exit.
export TEST_REPORT_JSON="$PWD/$TEST_REPORT_JSON"
rc=0
TEST_SCENARIO=early bash runner.sh > early.log || rc=$?
test "$rc" -eq 7
node - "$TEST_REPORT_JSON" <<'NODE'
const assert = require('node:assert/strict')
const report = JSON.parse(require('node:fs').readFileSync(process.argv[2], 'utf8'))
assert.equal(report.exitCode, 7)
assert.deepEqual(report.summary, { pass: 1, fail: 1, skip: 1 })
assert.deepEqual(report.checks[2], { step: 'module B', status: 'fail', message: 'line 1\npath\\file' })
NODE

# A directory cannot be replaced by a JSON file.
export TEST_REPORT_JSON=module
for mode in clean early; do
    rc=0
    TEST_SCENARIO="$mode" bash runner.sh > write.log 2>&1 || rc=$?
    grep -q 'Cannot write JSON test report: module' write.log
    if [ "$mode" = clean ]; then test "$rc" -eq 1; else test "$rc" -eq 7; fi
done
echo 'JSON report checks passed'
