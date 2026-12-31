#!/bin/bash
# Run the real dispatcher with isolated tool stubs. No package downloads.
set -eu
root=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
cp "$root/test.sh" .
mkdir -p bin specification parser-Java-Js parser-Go parser-PHP parser-Python/uast
touch parser-Python/uast/asttype_generated.py
export PATH="$PWD/bin:$PATH" CALLS="$PWD/calls"

cat >bin/tool <<'TOOL'
#!/bin/bash
name=${0##*/}
case "$name" in
    python*) exit 1 ;;
    npm|go|node) echo "${PWD##*/} $name $1" >> "$CALLS" ;;
esac
if [ "$name" = npm ] && [ "${FAIL_NPM:-}" = "$1" ]; then exit 1; fi
if [ "$name $1" = "npm test" ]; then
    echo "2 passing"
elif [ "$name $1" = "go test" ]; then
    if [ "${FAIL_GO:-0}" = 1 ]; then echo "FAIL example"; exit 1; fi
    echo "ok example"
fi
TOOL
for tool in npm node go python3 python3.10 python3.11 python3.12 python3.13; do
    cp bin/tool "bin/$tool"
    chmod +x "bin/$tool"
done

run() {
    local expected=$1 rc=0
    shift
    : > "$CALLS"
    bash test.sh "$@" > result 2>&1 || rc=$?
    if [ "$rc" != "$expected" ]; then cat result; exit 1; fi
}

run 0 --help
test ! -s "$CALLS"
run 2 --only parser-Go --only typo
test ! -s "$CALLS"
run 2 --only
test ! -s "$CALLS"

run 0 --only parser-Go --only parser-Java-Js --only parser-Go
diff - "$CALLS" <<'EXPECTED'
parser-Java-Js npm install
parser-Java-Js npm run
parser-Java-Js npm test
parser-Go go vet
parser-Go go test
EXPECTED
grep -Fq '[4/4]' result
grep -q 'SKIP: 0' result

run 0 --only parser-Python --only specification
diff - "$CALLS" <<'EXPECTED'
specification npm install
specification npm run
specification node ./scripts/generate-python-asttype.mjs
EXPECTED
# Assert that the progress denominator matches every emitted step, including
# any additional Python checks, without hard-coding the size of that suite.
steps=$(grep -Ec '\[[0-9]+/[0-9]+\]' result)
grep -Fq "[$steps/$steps]" result
grep -Fq 'parser-Python (need python3' result
grep -Fq 'parser-Python regression test (need python3' result
skips=$(grep -c '(skipped)' result)
grep -Fq "SKIP: $skips" result

run 0 --only parser-PHP
diff - "$CALLS" <<'EXPECTED'
parser-PHP npm install
parser-PHP npm run
parser-PHP npm test
EXPECTED
FAIL_NPM=install run 1 --only parser-PHP
test "$(cat "$CALLS")" = "parser-PHP npm install"
grep -q 'SKIP: 2' result
FAIL_NPM=test run 1 --only parser-PHP
grep -q 'FAIL: 1' result

FAIL_GO=1 run 1 --only parser-Go
grep -q 'FAIL: 1' result
run 0
cp "$CALLS" all
run 0 --only parser-Go --only parser-Python --only parser-Java-Js
cmp "$CALLS" all
echo "Module selection checks passed"
