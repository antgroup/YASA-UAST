#!/usr/bin/env bash
# Exercise the real runner with isolated tools and no downloads.
set -euo pipefail
root=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cd "$work"
cp "$root/test.sh" .
mkdir -p bin specification/node_modules parser-Java-Js/node_modules parser-Go parser-Python/uast
touch parser-Python/uast/asttype_generated.py
cat > bin/npm <<'SH'
#!/usr/bin/env bash
if [[ $1 == test ]]; then
    case $CASE in
        mocha) echo 'runner unavailable'; exit 2 ;;
        assertion) echo '1 failing'; echo 'AssertionError'; exit 1 ;;
        after) echo '2 passing'; exit 3 ;;
        *) echo '2 passing' ;;
    esac
fi
SH
cat > bin/go <<'SH'
#!/usr/bin/env bash
if [[ $1 == vet ]]; then
    if [[ $CASE == vet ]]; then exit 4; fi
elif [[ $CASE == go ]]; then
    echo 'module unavailable'; exit 5
else
    echo 'ok example'
fi
SH
cat > bin/node <<'SH'
#!/usr/bin/env bash
if [[ $CASE == generate ]]; then echo 'generation stopped'; exit 6; fi
SH
for py in python3.13 python3.12 python3.11 python3.10 python3; do
    printf '#!/bin/bash\nexit 1\n' > "bin/$py"
done
chmod +x bin/*
export PATH="$PWD/bin:$PATH"
failed=0
check() {
    local rc=0
    FAIL_ON_SKIP=0 CASE=$1 bash ./test.sh >output 2>&1 || rc=$?
    if [[ $rc == "$2" ]] && grep -Fq "$3" output; then
        echo "PASS $1"
    else
        echo "FAIL $1 (exit $rc, expected $2 with $3)"; failed=1
    fi
}
check success 0 'All checks passed'
check mocha 1 'runner unavailable'
check assertion 1 '1 failing'
check after 1 'exit code 3'
check vet 1 'parser-Go vet'
check go 1 'module unavailable'
check generate 1 'generation stopped'

# Exercise Python checks without creating a real virtual environment.
mkdir -p parser-Python/.venv313/bin
printf '#!/usr/bin/env bash\nexit 0\n' > bin/python3.13
cat > parser-Python/.venv313/bin/python3 <<'SH'
#!/usr/bin/env bash
case $1 in
    -) cat >/dev/null; echo ok ;;
    uast/builder.py)
        while [[ $# -gt 0 && $1 != --output ]]; do shift; done
        [[ $# -ge 2 ]] || exit 9
        echo '{}' > "$2" || exit 9
        if [[ $CASE == smoke ]]; then echo 'builder stopped'; exit 7; fi ;;
    test/run_regression.py)
        echo 'python regression OK (1 cases)'
        if [[ $CASE == regression ]]; then echo 'teardown failed'; exit 8; fi ;;
esac
SH
chmod +x bin/python3.13 parser-Python/.venv313/bin/python3
check python 0 'parser-Python: smoke test OK'
check smoke 1 'builder stopped'
check regression 1 'teardown failed'
exit "$failed"
