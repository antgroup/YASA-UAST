#!/usr/bin/env bash
set -eu
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 GIT_ALLOW_PROTOCOL=file
export GIT_AUTHOR_NAME=Test GIT_AUTHOR_EMAIL=test@example.invalid GIT_COMMITTER_NAME=Test GIT_COMMITTER_EMAIL=test@example.invalid
cd "$work"
git init -q --bare -b main origin.git
git init -q -b main producer
cd producer
git remote add origin "$work/origin.git"
cp "$here/release-tag.sh" .
printf '#!/bin/bash\nexit 0\n' > test.sh
chmod +x test.sh
git add .; git commit -qm initial
git tag v0.2.1
git push -q origin HEAD --tags
git clone -q "$work/origin.git" "$work/client"
git tag v0.2.2
git push -q origin refs/tags/v0.2.2
cd "$work/client"
chmod +x test.sh
rc=0; bash release-tag.sh >log 2>&1 || rc=$?
[[ $rc == 0 ]] && git show-ref --verify --quiet refs/tags/v0.2.3 || { cat log; exit 1; }
echo PASS stale
cd "$work"
git clone -q --no-tags "$work/origin.git" empty
cd empty
chmod +x test.sh
rc=0; bash release-tag.sh v0.3.0 >log 2>&1 || rc=$?
[[ $rc == 0 ]] || { cat log; exit 1; }
git ls-remote --exit-code --refs origin refs/tags/v0.3.0 >/dev/null
echo PASS explicit
if bash release-tag.sh v0.3.0 >log 2>&1; then exit 1; fi
grep -q 'already exists locally' log
echo PASS local-duplicate
if bash release-tag.sh v0.2.1 >log 2>&1; then exit 1; fi
grep -q 'already exists on origin' log
[[ -z $(git tag -l v0.2.1) ]]
echo PASS remote-duplicate
git remote set-url origin "$work/missing.git"
if bash release-tag.sh v0.4.0 >log 2>&1; then exit 1; fi
[[ -z $(git tag -l v0.4.0) ]]
echo PASS unavailable
git remote set-url origin "$work/origin.git"
git branch v0.4.0
bash release-tag.sh v0.4.0 >log 2>&1 || { cat log; exit 1; }
git ls-remote --exit-code --refs origin refs/tags/v0.4.0 >/dev/null
[[ -z $(git ls-remote origin refs/heads/v0.4.0) ]]
echo PASS branch-name
git tag v0.5.09
bash release-tag.sh >log 2>&1 || { cat log; exit 1; }
git ls-remote --exit-code --refs origin refs/tags/v0.5.10 >/dev/null
echo PASS leading-zero
git tag v9x2y3
if bash release-tag.sh >log 2>&1; then exit 1; fi
grep -q 'Cannot auto-bump' log
echo PASS invalid-tag
printf '#!/bin/bash\nexit 7\n' > test.sh
if bash release-tag.sh v1.0.0 >log 2>&1; then exit 1; fi
[[ -z $(git tag -l v1.0.0) ]]
echo PASS failed-tests
cd "$work"
git init -q --bare -b main first.git
git clone -q --no-tags producer first
cd first
chmod +x test.sh
git remote set-url origin "$work/first.git"
bash release-tag.sh >log 2>&1 || { cat log; exit 1; }
git ls-remote --exit-code --refs origin refs/tags/v0.1.0 >/dev/null
echo PASS first-release
# Explicit prereleases are supported. Do not guess a stable version from one.
bash release-tag.sh v1.0.0-beta.1 >log 2>&1 || { cat log; exit 1; }
git ls-remote --exit-code --refs origin refs/tags/v1.0.0-beta.1 >/dev/null
if bash release-tag.sh >log 2>&1; then exit 1; fi
grep -q 'Cannot auto-bump' log
echo PASS prerelease
# A rejected push must not be announced as a successful release.
printf '#!/bin/sh
exit 1
' > "$work/first.git/hooks/pre-receive"
chmod +x "$work/first.git/hooks/pre-receive"
if bash release-tag.sh v1.0.0 >log 2>&1; then exit 1; fi
grep -Fq 'Local tag v1.0.0 retained' log
[[ $(git cat-file -t refs/tags/v1.0.0) == tag ]]
[[ -z $(git ls-remote origin refs/tags/v1.0.0) ]]
mv "$work/first.git/hooks/pre-receive" "$work/first.git/hooks/pre-receive.disabled"
git push -q origin refs/tags/v1.0.0
[[ $(git ls-remote origin refs/tags/v1.0.0 | cut -f1) == $(git rev-parse refs/tags/v1.0.0) ]]
echo PASS rejected-and-retried
# A higher remote version must not cause an older checkout to publish a rollback.
cd "$work/producer"
git commit -qm 'newer code' --allow-empty
git tag -a v0.6.0 -m 'newer release'
git push -q origin HEAD refs/tags/v0.6.0
cd "$work/client"
if bash release-tag.sh >log 2>&1; then exit 1; fi
grep -Fq 'Cannot confirm HEAD contains v0.6.0' log
[[ -z $(git tag -l v0.6.1) && -z $(git ls-remote origin refs/tags/v0.6.1) ]]
echo PASS unknown-commit
git fetch -q --no-tags origin main
if bash release-tag.sh >log 2>&1; then exit 1; fi
grep -Fq 'Cannot confirm HEAD contains v0.6.0' log
[[ -z $(git tag -l v0.6.1) ]]
echo PASS behind
git merge -q --ff-only FETCH_HEAD
git commit -qm 'next release' --allow-empty
bash release-tag.sh >log 2>&1 || { cat log; exit 1; }
[[ $(git --git-dir="$work/origin.git" rev-parse 'refs/tags/v0.6.1^{}') == $(git rev-parse HEAD) ]]
echo PASS descendant

# A retained local version must not hide a newer commit already published on origin.
cd "$work/producer"
git fetch -q origin refs/tags/v0.6.1
git merge -q --ff-only FETCH_HEAD
git commit -qm 'another release' --allow-empty
git tag -a v0.6.3 -m 'published'
git push -q origin HEAD refs/tags/v0.6.3
cd "$work/client"
git tag v0.6.4
git fetch -q --no-tags origin main
if bash release-tag.sh >log 2>&1; then exit 1; fi
grep -Fq 'Cannot confirm HEAD contains v0.6.3' log
[[ -z $(git tag -l v0.6.5) && -z $(git ls-remote origin refs/tags/v0.6.5) ]]
echo PASS retained-local-tag
git merge -q --ff-only FETCH_HEAD
bash release-tag.sh >log 2>&1 || { cat log; exit 1; }
[[ $(git --git-dir="$work/origin.git" rev-parse 'refs/tags/v0.6.5^{}') == $(git rev-parse HEAD) ]]
echo PASS retained-after-update
