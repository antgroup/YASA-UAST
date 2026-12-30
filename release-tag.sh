#!/bin/bash
# 先跑全量测试，通过后再打新 tag 并 push，避免对已有 tag 重复建 release（422 already_exists）
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT_DIR"

# 1) 全量测试
echo "========== Running full test suite =========="
./test.sh

# 2) 显式参数优先。浅克隆和 --no-tags 克隆不一定有远端的版本标签。
if ! REMOTE_TAGS=$(git ls-remote --tags origin); then
  echo 'Cannot read tags from origin. No release tag created.' >&2
  exit 1
fi
REMOTE_VERSIONS=$(printf '%s\n' "$REMOTE_TAGS" | cut -f2 | sed -e '/[~^][{]}$/d' -e 's|^refs/tags/||')
if [ -n "${1:-}" ]; then
  NEW_TAG="$1"
else
  LOCAL_VERSIONS=$(git tag -l 'v*')
  LATEST_TAG=$(printf '%s\n' "$LOCAL_VERSIONS" "$REMOTE_VERSIONS" | sed -n '/^v/p' | sort -V | tail -1)
  if [ -z "$LATEST_TAG" ]; then
    NEW_TAG="v0.1.0"
  elif [[ "$LATEST_TAG" =~ ^v([0-9]+)[.]([0-9]+)[.]([0-9]+)$ ]]; then
    # 对附注标签优先使用解引用后的提交。浅克隆若无法证明包含上版，则停止。
    PREVIOUS=$(awk -v ref="refs/tags/$LATEST_TAG" '
      $2 == ref { tag = $1 }
      $2 == ref "^{}" { commit = $1 }
      END { print commit ? commit : tag }
    ' <<< "$REMOTE_TAGS")
    if [ -z "$PREVIOUS" ]; then
      PREVIOUS="refs/tags/$LATEST_TAG"
    fi
    if ! git merge-base --is-ancestor "$PREVIOUS" HEAD; then
      echo "Cannot confirm HEAD contains $LATEST_TAG. Fetch and check the release branch before retrying." >&2
      exit 1
    fi
    PATCH=$((10#${BASH_REMATCH[3]} + 1))
    NEW_TAG="v${BASH_REMATCH[1]}.${BASH_REMATCH[2]}.$PATCH"
  else
    echo "Cannot auto-bump tag from: $LATEST_TAG" >&2
    exit 1
  fi
fi

if git show-ref --verify --quiet "refs/tags/$NEW_TAG"; then
  echo "Error: tag $NEW_TAG already exists locally." >&2
  exit 1
fi
if grep -Fxq -- "$NEW_TAG" <<< "$REMOTE_VERSIONS"; then
  echo "Error: tag $NEW_TAG already exists on origin." >&2
  exit 1
fi

# 3) 打 tag 并 push
echo ""
echo "========== Creating and pushing tag: $NEW_TAG =========="
git tag -a "$NEW_TAG" -m "Release $NEW_TAG"
if ! git push origin "refs/tags/$NEW_TAG"; then
  echo "Push failed. Local tag $NEW_TAG retained. Check origin before retrying." >&2
  exit 1
fi

echo ""
echo "Done. CI will create the release for $NEW_TAG."
