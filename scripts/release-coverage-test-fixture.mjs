import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

// Supply the actual release guard with a green, attempt-qualified CI response.
// Archive and tag fixtures still exercise their real shell steps and writes.
export function exactCoverageFixture(root, bin, sha, tree, workspace = root) {
  const policy = path.join(workspace, '.release-policy/scripts');
  mkdirSync(policy, { recursive: true });
  copyFileSync(
    new URL('./release-main-coverage.sh', import.meta.url),
    path.join(policy, 'release-main-coverage.sh'),
  );
  copyFileSync(
    new URL('./release-tag-source.sh', import.meta.url),
    path.join(policy, 'release-tag-source.sh'),
  );
  const repo = 'footprintjs/agentfootprint';
  const run = 702;
  const job = (name) => ({
    name,
    status: 'completed',
    conclusion: 'success',
    head_sha: sha,
    run_id: run,
    run_attempt: 1,
  });
  const jobs = [
    job('coverage'),
    { ...job('tested-tree'), steps: [{ name: 'tested tree ' + tree, conclusion: 'success' }] },
  ];
  const responses = {
    tree,
    runs: {
      total_count: 1,
      workflow_runs: [
        {
          id: run,
          event: 'push',
          head_branch: 'main',
          head_repository: { full_name: repo },
          head_sha: sha,
          run_attempt: 1,
          status: 'completed',
          conclusion: 'success',
        },
      ],
    },
    jobs: { total_count: jobs.length, jobs },
  };
  const evidence = path.join(root, 'ci-evidence.json');
  writeFileSync(evidence, JSON.stringify(responses));
  writeFileSync(
    path.join(bin, 'gh'),
    `#!/usr/bin/env bash
if [ "$1" = release ]; then
  [ "$2" = create ] || exit 1
  printf '%s\\n' "$@" >> "$CALLS"
  exit 0
fi
if [ "$1" = api ] && [ "$2" = "repos/$REPO/compare/$SHA...main" ]; then
  if ! git merge-base --is-ancestor "$SHA" main; then echo diverged
  elif [ "$(git rev-parse main)" = "$SHA" ]; then echo identical
  else echo ahead
  fi
  exit 0
fi
[ "$1 $2 $3" = "api --method GET" ] || exit 1
case "$4" in
  "repos/$REPO/git/commits/$SHA") jq -r .tree "$CI_EVIDENCE" ;;
  "repos/$REPO/actions/workflows/ci.yml/runs?event=push&branch=main&head_sha=$SHA&per_page=100")
    jq .runs "$CI_EVIDENCE" ;;
  "repos/$REPO/actions/runs/702/attempts/1/jobs?per_page=100") jq .jobs "$CI_EVIDENCE" ;;
  *) exit 1 ;;
esac
`,
    { mode: 0o700 },
  );
  return {
    CI_EVIDENCE: evidence,
    COVERAGE_API_TOKEN: 'fixture-token',
    EVENT_NAME: 'push',
    GITHUB_STEP_SUMMARY: path.join(root, 'coverage-summary'),
    GITHUB_WORKSPACE: workspace,
    REPO: repo,
    SHA: sha,
  };
}
