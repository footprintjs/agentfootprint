#!/usr/bin/env bash
# Check the exact main push's aggregate coverage and tested tree. A release
# build can supply exact-source coverage only when the normal run never tested
# it. Write steps repeat the lookup and never wait for pending evidence.
set -euo pipefail

PHASE="$1"
WAIT_SECONDS="${2:-0}"

refuse() {
  echo "::error::Main coverage for $SHA: $1"
  exit 1
}

fallback() {
  local reason="$1"
  if [ "$PHASE" = preflight ]; then
    printf 'fallback=true\n' >> "$GITHUB_OUTPUT"
    printf '**Main coverage:** %s. Build must cover pinned source `%s`.\n' \
      "$reason" "$SHA" >> "$GITHUB_STEP_SUMMARY"
  elif [ "${LOCAL_COVERAGE_SHA:-}" = "$SHA" ]; then
    printf '**Main coverage:** %s. Release build covered pinned source `%s`.\n' \
      "$reason" "$SHA" >> "$GITHUB_STEP_SUMMARY"
  else
    refuse "$reason and the release build has no coverage for this commit"
  fi
  exit 0
}

[[ "$PHASE" = preflight || "$PHASE" = write ]] || refuse "invalid verification phase"
[[ "$REPO" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]] || refuse "invalid repository"
[[ "$WAIT_SECONDS" =~ ^(0|[1-9][0-9]*)$ ]] || refuse "invalid wait budget"
[[ "$SHA" =~ ^[0-9a-f]{40}$ ]] || refuse "plan pinned no commit"
TREE="$(gh api --method GET "repos/$REPO/git/commits/$SHA" --jq .tree.sha)" ||
  refuse "could not read the commit tree"
[[ "$TREE" =~ ^[0-9a-f]{40}$ ]] || refuse "commit has no readable tree"

latest_run() {
  gh api --method GET "repos/$REPO/actions/workflows/ci.yml/runs?event=push&branch=main&head_sha=$SHA&per_page=100" |
    jq -c --arg repo "$REPO" --arg sha "$SHA" '
      if (.workflow_runs | type != "array") or .total_count != (.workflow_runs | length)
        then error("incomplete CI runs") else
        [.workflow_runs[] | select(.event == "push" and .head_branch == "main"
          and .head_sha == $sha and .head_repository.full_name == $repo)] as $matching
        | ($matching | max_by(.id)) as $run
        | if $run == null then {count: 0}
          elif ($run.id | type != "number" or . <= 0 or floor != .) or
            ($run.run_attempt | type != "number" or . <= 0 or floor != .) or
            ($run.status | type != "string") then error("invalid CI run identity")
          else ($run | {id, run_attempt, status, conclusion, path, workflow_id, repository: .repository.full_name}) +
            {count: ($matching | length)} end
      end'
}

coverage_result() {
  local attempt="$1"
  gh api --method GET "repos/$REPO/actions/runs/$RUN/attempts/$attempt/jobs?per_page=100" |
    jq -er --arg sha "$SHA" --arg tree "$TREE" --argjson run "$RUN" --argjson attempt "$attempt" \
      --arg literal 'tested tree ${{ steps.tree.outputs.hash }}' '
      def green: .status == "completed" and .conclusion == "success";
      if (.jobs | type != "array") or .total_count != (.jobs | length) or
        any(.jobs[]; .run_id != $run or .head_sha != $sha or .run_attempt != $attempt)
        then error("incomplete or crossed CI attempt")
      else
        [.jobs[] | select(.name == "coverage")] as $coverage
        | [.jobs[] | select(.name == "tested-tree")] as $proof
        | [$proof[] | (.steps // [])[] | select(.name | startswith("tested tree ")) | {name, conclusion}] as $trees
        | [{name: ("tested tree " + $tree), conclusion: "success"}] as $expected
        | (($coverage | length == 1 and all(.[]; green)) and
            ($proof | length == 1 and all(.[]; green))) as $passed
        | if $passed and $trees == $expected then "covered"
          elif $passed and $trees == [] then "unrendered-missing"
          elif $passed and $trees == [{name: $literal, conclusion: "success"}] then "unrendered-literal"
          elif (.jobs | length == 0) then "unstarted"
          elif ($coverage | length <= 1 and all(.[]; green)) and
            ($proof | length <= 1 and all(.[]; green)) and
            ($trees == [] or $trees == $expected) then "missing"
          else "refused" end
      end'
}

# An unrendered display name can be recovered only for the audited CI
# definition. Its tested-tree job runs pinned checkout on the push SHA, then
# computes HEAD's Git tree without loading dependencies or running project code.
# Read the workflow blob from that SHA's Git tree, rather than trusting job logs
# or a same-named workflow at the current tip.
workflow_entry() {
  local object="$1" path="$2" mode="$3" kind="$4"
  gh api --method GET "repos/$REPO/git/trees/$object" |
    jq -er --arg object "$object" --arg path "$path" --arg mode "$mode" --arg kind "$kind" '
      select(.sha == $object and .truncated == false and (.tree | type == "array"))
      | [.tree[] | select(.path == $path)]
      | select(length == 1)
      | .[0] | select(.mode == $mode and .type == $kind)
      | .sha | strings | select(test("^[0-9a-f]{40}$"))'
}

has_audited_tree_proof() {
  local github_tree workflows_tree ci_blob
  [ "$REPO" = footprintjs/agentfootprint ] || return 1
  jq -e --arg repo "$REPO" '
    .conclusion == "success" and .path == ".github/workflows/ci.yml" and
    .workflow_id == 247073236 and .repository == $repo
  ' <<<"$RUN_STATE" >/dev/null || return 1
  github_tree="$(workflow_entry "$TREE" .github 040000 tree)" || return 1
  workflows_tree="$(workflow_entry "$github_tree" workflows 040000 tree)" || return 1
  ci_blob="$(workflow_entry "$workflows_tree" ci.yml 100644 blob)" || return 1
  [ "$ci_blob" = 5b7aa43b4e33173bd133b6a5910f6665918b6de5 ]
}

DEADLINE=$((SECONDS + WAIT_SECONDS))
while true; do
  RUN_STATE="$(latest_run)" || refuse "could not list matching CI runs"
  if jq -e '.count == 0' <<<"$RUN_STATE" >/dev/null && [ "$EVENT_NAME" = release ]; then
    # An admitted legacy tag can name a main ancestor that was never a push tip.
    CONFIRMED="$(latest_run)" || refuse "could not confirm the missing legacy CI run"
    if [ "$CONFIRMED" = "$RUN_STATE" ]; then
      fallback "no exact main push exists for the legacy tag"
    fi
  fi
  if jq -e '.status == "completed"' <<<"$RUN_STATE" >/dev/null; then
    RUN="$(jq -r .id <<<"$RUN_STATE")"
    ATTEMPT="$(jq -r .run_attempt <<<"$RUN_STATE")"
    RESULT="$(coverage_result "$ATTEMPT")" || refuse "could not qualify jobs for CI run $RUN attempt $ATTEMPT"
    PROOF_METHOD="rendered CI tree step"
    if [[ "$RESULT" = unrendered-* ]]; then
      FIRST_RESULT="$RESULT"
      AUDITED=false
      if has_audited_tree_proof; then
        AUDITED=true
      fi
      # Backfill can change the attempt's Jobs rows during Git reads. Honor
      # contradictory evidence before the final check for a replacement run.
      RESULT="$(coverage_result "$ATTEMPT")" || refuse "could not refresh jobs for CI run $RUN attempt $ATTEMPT"
      if [[ "$RESULT" = unrendered-* && "$AUDITED" = true ]]; then
        RESULT=covered
        PROOF_METHOD="pinned CI workflow and Git tree"
      elif [[ "$FIRST_RESULT" = unrendered-missing && "$RESULT" = unrendered-missing ]]; then
        # Preserve the pre-proof legacy route for genuinely absent evidence.
        RESULT=missing
      elif [[ "$RESULT" = missing || "$RESULT" = unstarted ]]; then
        # Both named jobs were originally present. Losing a job is not a
        # legacy run without coverage evidence.
        RESULT=refused
      fi
    fi
    CONFIRMED="$(latest_run)" || refuse "could not confirm CI run $RUN"
    if [ "$CONFIRMED" = "$RUN_STATE" ]; then
      if [ "$RESULT" = covered ]; then
        printf '**Main coverage:** [CI run %s, attempt %s](https://github.com/%s/actions/runs/%s/attempts/%s) passed on tree `%s` (%s).\n' \
          "$RUN" "$ATTEMPT" "$REPO" "$RUN" "$ATTEMPT" "$TREE" "$PROOF_METHOD" >> "$GITHUB_STEP_SUMMARY"
        exit 0
      fi
      # GitHub can replace the one pending main run before any jobs start.
      # A second run or attempt could hide an earlier real failure.
      if jq -e '.count == 1 and .run_attempt == 1' <<<"$RUN_STATE" >/dev/null; then
        CONCLUSION="$(jq -r .conclusion <<<"$RUN_STATE")"
        if [ "$RESULT" = unstarted ] && [ "$CONCLUSION" = cancelled ]; then
          fallback "the exact main push was cancelled before any CI jobs ran"
        fi
        if [ "$RESULT" = missing ] && [ "$CONCLUSION" = success ] && [ "$EVENT_NAME" = release ]; then
          fallback "the legacy main run predates the exact coverage proof"
        fi
      fi
      refuse "CI run $RUN attempt $ATTEMPT lacks successful full coverage and exact tree proof"
    fi
  fi
  if (( SECONDS >= DEADLINE )); then
    if (( WAIT_SECONDS == 0 )); then
      refuse "normal CI push is missing, unfinished or changed during verification"
    fi
    refuse "timed out waiting for the normal CI push run"
  fi
  sleep 30
done
