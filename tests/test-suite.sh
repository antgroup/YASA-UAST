#!/usr/bin/env bash
set -eu

# Exercise the real suite with Go and Python absent, regardless of the host PATH.
root=$(cd "$(dirname "$0")/.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
mkdir -p "$tmp"/{specification/node_modules,parser-Java-Js/node_modules,parser-Go,parser-Python/uast}
cp "$root/test.sh" "$tmp/test.sh"
touch "$tmp/parser-Python/uast/asttype_generated.py"

check() {
    local name=$1 expected=$2 message=$3 status=0 output
    output=$("$BASH" -c '
        # Keep only the utilities needed by the suite on this path.
        original_path=$PATH
        PATH=/nonexistent
        for tool in dirname grep head tail; do
            hash -p "$(PATH=$original_path type -P "$tool")" "$tool"
        done
        npm() {
            if [[ $1 == test ]]; then echo "1 passing"
            elif [[ $PWD == */specification ]]; then return "$build_status"
            fi
        }
        node() { :; }
        source "$0"
    ' "$tmp/test.sh" 2>&1) || status=$?
    if [[ $status != "$expected" || $output != *"$message"* ]] ||
       [[ $status != 0 && $output == *"All checks passed."* ]] ||
       [[ $status == 2 && $output == *"npm install"* ]] ||
       [[ $build_status != 0 && ( $output != *"specification build (exit code 3)"* || $output == *"FAIL_ON_SKIP=1"* ) ]]; then
        printf 'not ok - %s (exit %s, expected %s)\n%s\n' "$name" "$status" "$expected" "$output" >&2
        failed=1
    else
        echo "ok - $name"
    fi
}

failed=0
export build_status=0
unset FAIL_ON_SKIP
check "default allows skips" 0 "go not installed"
FAIL_ON_SKIP=0 check "explicit opt-out allows skips" 0 "go not installed"
FAIL_ON_SKIP=1 check "strict rejects skips" 1 "FAIL_ON_SKIP=1"
FAIL_ON_SKIP=yes check "invalid setting" 2 "FAIL_ON_SKIP"
build_status=3
FAIL_ON_SKIP=1 check "build failure takes precedence" 1 "Failed steps:"
exit "$failed"
