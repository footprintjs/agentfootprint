#!/usr/bin/env bash
# Return whether the exact remote version tag is absent or points to the plan.
set -euo pipefail

mode="$1"
version="$2"
source="$3"
ref="refs/tags/v$version"

refuse() {
  printf '::error::Tag v%s: %s\n' "$version" "$1" >&2
  exit 1
}

[[ "$mode" = require || "$mode" = allow-absent ]] || refuse "invalid check mode"
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-rc\.[0-9]+)?$ ]] || refuse "invalid version"
[[ "$source" =~ ^[0-9a-f]{40}$ ]] || refuse "invalid planned commit"

rows=""
if rows="$(git -C "$GITHUB_WORKSPACE" ls-remote --exit-code origin "$ref" "$ref^{}")"; then
  :
else
  [ "$?" = 2 ] || refuse "could not read the exact remote tag"
fi

direct=""
peeled=""
while IFS=$'\t' read -r object name; do
  case "$name" in
    "$ref")
      [[ -z "$direct" && "$object" =~ ^[0-9a-f]{40}$ ]] || refuse "ambiguous tag ref"
      direct="$object" ;;
    "$ref^{}")
      [[ -z "$peeled" && "$object" =~ ^[0-9a-f]{40}$ ]] || refuse "ambiguous peeled tag"
      peeled="$object" ;;
  esac
done <<<"$rows"

if [ -z "$direct" ]; then
  [[ -z "$peeled" && "$mode" = allow-absent ]] || refuse "exact tag is missing"
  printf 'absent\n'
else
  [ "${peeled:-$direct}" = "$source" ] || refuse "tag does not point to the planned commit"
  printf 'matching\n'
fi
