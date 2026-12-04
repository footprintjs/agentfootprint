#!/usr/bin/env bash
# Select the main commit that introduced the untagged stable version.
set -euo pipefail
export GIT_NO_REPLACE_OBJECTS=1

version="$1"
[[ "$REPO" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]]
[ "$(git rev-parse --is-shallow-repository)" = false ]
tip="$(git rev-parse --verify HEAD)"
manifests="$(git log --first-parent --format=%H "$tip" -- package.json)"
source=""
while IFS= read -r commit; do
  [[ "$commit" =~ ^[0-9a-f]{40}$ ]]
  recorded="$(git show "$commit:package.json" | jq -er '.version | strings')"
  if [ "$recorded" != "$version" ]; then
    break
  fi
  source="$commit"
done <<<"$manifests"
[ -n "$source" ]
git merge-base --is-ancestor "$source" "$tip"

if [ "$source" != "$tip" ]; then
  # A tooling or feature change can be at the tip while the previous release
  # waits. An older source must be the merge of its own same-repo release PR.
  gh api --method GET --paginate --slurp "repos/$REPO/commits/$source/pulls?per_page=100" |
    jq -e --arg sha "$source" --arg repo "$REPO" '
      select(type == "array" and all(.[]; type == "array"))
      | flatten(1)
      | map(select(.merge_commit_sha == $sha and (.merged_at | type == "string")
        and .base.ref == "main" and .base.repo.full_name == $repo
        and .head.ref == "release/next" and .head.repo.full_name == $repo))
      | length == 1' >/dev/null
fi

printf '%s\n' "$source"
