import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  jobBlock,
  needsOf,
  readWorkflow,
  runScript,
  stepKey,
  stepsOf,
} from '../helpers/workflowText';

const publish = readWorkflow('publish.yml');
const gate = jobBlock(publish, 'main-coverage');
const policy = 'scripts/release-main-coverage.sh';
const script = readFileSync(new URL('../../' + policy, import.meta.url), 'utf8');
const check = 'bash "$GITHUB_WORKSPACE/.release-policy/' + policy + '"';
const repo = 'footprintjs/agentfootprint';
const commit = '1'.repeat(40);
const tree = '2'.repeat(40);
const wrongRevision = '3'.repeat(40);
const older = 701;
const latest = 702;

function ciRun(id: number) {
  return {
    id,
    run_attempt: 1,
    head_branch: 'main',
    head_sha: commit,
    head_repository: { full_name: repo },
    event: 'push',
    status: 'completed',
    conclusion: 'success',
  };
}

function ciJob(name: string, steps: Array<{ name: string; conclusion: string }> = []) {
  return {
    name,
    steps,
    status: 'completed',
    conclusion: 'success',
    run_id: latest,
    run_attempt: 1,
    head_sha: commit,
  };
}

function covered() {
  return {
    runs: [ciRun(latest)],
    jobs: [
      ciJob('coverage'),
      ciJob('tested-tree', [{ name: 'tested tree ' + tree, conclusion: 'success' }]),
    ],
  };
}

type World = ReturnType<typeof covered>;

// The only reads are the exact CI queries and an absent GitHub release.
// Writes are captured locally and no fixture has access to a real token.
const fakeGithub = `#!/usr/bin/env bash
if [ "$1" = release ]; then
  [ "$2" = create ] || exit 1
  printf '%s\\n' "gh $*" >> "$WRITES"
  exit 0
fi
[ "$1 $2 $3" = 'api --method GET' ] || exit 1
shift 2
printf '%s\\n' "$2" >> "$CALLS"
case "$2" in
  "repos/$REPO/git/commits/$SHA") printf '%s\\n' "$TREE" ;;
  "repos/$REPO/actions/workflows/ci.yml/runs?event=push&branch=main&head_sha=$SHA&per_page=100")
    jq '{ workflow_runs: .runs, total_count: (.runs | length) }' "$WORLD" ;;
  "repos/$REPO/actions/runs/702/attempts/"[12]"/jobs?per_page=100")
    jq '{ jobs: .jobs, total_count: (.jobs | length) }' "$WORLD" || exit 1
    if [ -f "$DURING_READ" ]; then mv "$DURING_READ" "$WORLD"; fi ;;
  "repos/$REPO/actions/runs/701/attempts/1/jobs?per_page=100")
    jq --argjson run 701 '{ jobs: [.jobs[] | .run_id = $run], total_count: (.jobs | length) }' "$OLDER" ;;
  *) exit 1 ;;
esac
`;

const fakeGit = `#!/usr/bin/env bash
case "$1" in
  ls-remote) exit 2 ;;
  tag|push) printf '%s\\n' "git $*" >> "$WRITES" ;;
  rev-parse) [ "$2" = HEAD ] && echo "$SHA" ;;
  diff) [ "$*" = 'diff --quiet HEAD --' ] ;;
  *) exit 1 ;;
esac
`;

const fakeNpm = `#!/usr/bin/env bash
case "$1" in
  run) [ "$2" = test:coverage ] && echo "local coverage $SHA" >> "$WRITES" ;;
  --version) [ -z "\${COVERAGE_API_TOKEN:-}" ] && echo '11.19.0' ;;
  publish)
    [ -z "\${GH_TOKEN:-}" ] && [ -z "\${COVERAGE_API_TOKEN:-}" ] &&
      printf '%s\\n' "npm $*" >> "$WRITES" ;;
  *) exit 1 ;;
esac
`;

const stage = `#!/usr/bin/env bash
[ "$1 $2" = "$VERIFY_DIR/verify.cjs stage" ] || exit 1
printf '%s\\n' "npmtag=$FIXTURE_NPM_TAG"
`;

const mutations = [
  { job: 'release', step: 'Tag', mode: 'publish', writes: ['git tag ', 'git push '] },
  { job: 'release', step: 'Tag', mode: 'rc', writes: ['git tag ', 'git push '] },
  { job: 'release', step: 'GitHub release', mode: 'publish', writes: ['gh release create '] },
  { job: 'release', step: 'GitHub release', mode: 'rc', writes: ['gh release create '] },
  { job: 'publish', step: 'Publish to npm', mode: 'publish', writes: ['npm publish '] },
  { job: 'publish', step: 'Publish to npm', mode: 'rc', writes: ['npm publish '] },
  { job: 'publish', step: 'Publish to npm', mode: 'legacy', writes: ['npm publish '] },
] as const;

type Mutation = (typeof mutations)[number];
type Changes = {
  afterWait?: World;
  duringRead?: World;
  retry?: { mutation: Mutation; world: World };
  runLocalCoverage?: boolean;
};

function checkCoverage(world: World, updates: Changes = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'af-main-coverage-'));
  try {
    const file = (name: string) => join(dir, name);
    writeFileSync(file('gh'), fakeGithub, { mode: 0o755 });
    writeFileSync(file('git'), fakeGit, { mode: 0o755 });
    writeFileSync(file('npm'), fakeNpm, { mode: 0o755 });
    writeFileSync(file('node'), stage, { mode: 0o755 });
    writeFileSync(file('CHANGELOG.md'), '## [20.0.0]\nA fixture release note.\n');
    writeFileSync(file('world.json'), JSON.stringify(world));
    writeFileSync(file('older.json'), JSON.stringify(covered()));
    writeFileSync(file('waited.json'), JSON.stringify(updates.afterWait ?? world));
    if (updates.duringRead) writeFileSync(file('rerun.json'), JSON.stringify(updates.duringRead));
    mkdirSync(file('.release-policy/scripts'), { recursive: true });
    writeFileSync(file('.release-policy/' + policy), script);
    writeFileSync(file('sleep'), '#!/usr/bin/env bash\ncp "$AFTER_WAIT" "$WORLD"\n', {
      mode: 0o755,
    });
    for (const name of ['summary', 'calls', 'writes', 'outputs']) writeFileSync(file(name), '');
    const run = (cmd: string, extra: Record<string, string> = {}) =>
      spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', cmd], {
        encoding: 'utf8',
        cwd: dir,
        timeout: 8_000,
        env: {
          PATH: `${dir}:${process.env.PATH ?? ''}`,
          REPO: repo,
          SHA: commit,
          TREE: tree,
          GH_TOKEN: 'fixture-token',
          EVENT_NAME: updates.retry?.mutation.mode === 'legacy' ? 'release' : 'push',
          GITHUB_WORKSPACE: dir,
          GITHUB_STEP_SUMMARY: file('summary'),
          GITHUB_OUTPUT: file('outputs'),
          RUNNER_TEMP: dir,
          VERIFY_DIR: dir,
          INCOMING_DIR: dir,
          VERSION: '20.0.0',
          MODE: updates.retry?.mutation.mode === 'rc' ? 'rc' : 'publish',
          FIXTURE_NPM_TAG: updates.retry?.mutation.mode === 'rc' ? 'next' : 'latest',
          CALLS: file('calls'),
          WRITES: file('writes'),
          WORLD: file('world.json'),
          OLDER: file('older.json'),
          AFTER_WAIT: file('waited.json'),
          DURING_READ: file('rerun.json'),
          ...extra,
        },
      });
    const staged = run(check + ' preflight ' + (updates.afterWait ? '5' : '0'));
    let result = staged;
    let coverageSha = '';
    if (
      updates.runLocalCoverage &&
      readFileSync(file('outputs'), 'utf8').includes('fallback=true\n')
    ) {
      const fallback = stepsOf(jobBlock(publish, 'build')).find(
        (step) => stepKey(step, 'id') === 'local-coverage',
      );
      if (fallback === undefined) throw Error('Missing local coverage fallback');
      result = run(runScript(fallback));
      coverageSha = /^sha=(.+)$/m.exec(readFileSync(file('outputs'), 'utf8'))?.[1] ?? '';
    }
    if (updates.retry && result.status === 0) {
      const { mutation, world } = updates.retry;
      writeFileSync(file('world.json'), JSON.stringify(world));
      const step = stepsOf(jobBlock(publish, mutation.job)).find(
        (step) => stepKey(step, 'name') === mutation.step,
      );
      if (step === undefined) throw Error('Missing write step ' + mutation.step);
      result = run(runScript(step), {
        LOCAL_COVERAGE_SHA: coverageSha,
        ...(mutation.job === 'publish'
          ? { GH_TOKEN: '', COVERAGE_API_TOKEN: 'fixture-token' }
          : {}),
      });
    }
    return {
      stagedStatus: staged.status,
      coverageSha,
      status: result.status,
      log: result.stdout + result.stderr,
      summary: readFileSync(file('summary'), 'utf8'),
      calls: readFileSync(file('calls'), 'utf8').trim().split('\n'),
      writes: readFileSync(file('writes'), 'utf8').split('\n').filter(Boolean),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const canRun =
  Boolean(process.env.CI) ||
  ['bash', 'jq'].every((tool) => spawnSync(tool, ['--version']).status === 0);

describe.runIf(canRun)('Release main coverage check, run as written', () => {
  it('reuses a completed matching run without scheduling coverage again', () => {
    const result = checkCoverage(covered());
    expect(result.status, result.log).toBe(0);
    expect(result.summary).toContain(`/actions/runs/${latest}`);
    expect(result.summary).toContain(tree);
    expect(result.calls.filter((call) => call.includes('/jobs?'))).toHaveLength(1);
  });

  it.each(['not visible yet', 'queued', 'in_progress'])('waits when coverage is %s', (status) => {
    const world = covered();
    world.runs = status === 'not visible yet' ? [] : [{ ...ciRun(latest), status }];
    const result = checkCoverage(world, { afterWait: covered() });
    expect(result.status, result.log).toBe(0);
    expect(result.calls.filter((call) => call.includes('/ci.yml/runs?'))).toHaveLength(3);
    expect(result.calls.filter((call) => call.includes('/jobs?'))).toHaveLength(1);
  });

  it('does not accept job results after the run changed to a new attempt', () => {
    const duringRead = covered();
    duringRead.runs[0].run_attempt = 2;
    duringRead.runs[0].status = 'in_progress';
    const result = checkCoverage(covered(), { duringRead });
    expect(result.status, result.log).toBe(1);
    expect(result.summary).toBe('');
    expect(result.log).toContain('changed during verification');
  });

  const refusals: Array<[string, (world: World) => void]> = [
    [
      'the newest run failed coverage and an older run exists',
      (world) => {
        world.runs.push(ciRun(older));
        world.jobs[0].conclusion = 'failure';
      },
    ],
    [
      'coverage was skipped',
      (world) => {
        world.jobs[0].conclusion = 'skipped';
      },
    ],
    [
      'coverage was cancelled',
      (world) => {
        world.jobs[0].conclusion = 'cancelled';
      },
    ],
    [
      'coverage was missing',
      (world) => {
        world.jobs.shift();
      },
    ],
    [
      'the matching run was missing',
      (world) => {
        world.runs = [];
      },
    ],
    [
      'the only run was a PR run',
      (world) => {
        world.runs[0].event = 'pull_request';
      },
    ],
    [
      'the only run was on another branch',
      (world) => {
        world.runs[0].head_branch = 'release/next';
      },
    ],
    [
      'the main run was on another commit',
      (world) => {
        world.runs[0].head_sha = wrongRevision;
      },
    ],
    [
      'the coverage job was for another commit',
      (world) => {
        world.jobs[0].head_sha = wrongRevision;
      },
    ],
    [
      'the tree proof was for another tree',
      (world) => {
        world.jobs[1].steps[0].name = 'tested tree ' + wrongRevision;
      },
    ],
    [
      'the tree proof step failed',
      (world) => {
        world.jobs[1].steps[0].conclusion = 'failure';
      },
    ],
    [
      'the jobs of the newest run could not be read',
      (world) => {
        world.runs.push(ciRun(latest + 1));
      },
    ],
    [
      'both workflow reads show attempt 2 but the green jobs are labeled attempt 1',
      (world) => {
        world.runs[0].run_attempt = 2;
      },
    ],
    [
      'a job belongs to another run despite the attempt-specific read',
      (world) => {
        world.jobs[0].run_id = older;
      },
    ],
  ];

  it.each(refusals)('refuses publication when %s', (_reason, change) => {
    const world = covered();
    change(world);
    const result = checkCoverage(world);
    expect(result.status, result.log).toBe(1);
    expect(result.summary).toBe('');
    expect(result.log).toContain('::error::Main coverage for');
  });
});

describe.runIf(canRun)('coverage is checked again inside each actual write step', () => {
  it.each(mutations)(
    '$mode $step: a red or running rerun stops a previously staged release',
    (mutation) => {
      for (const status of ['completed', 'in_progress']) {
        const world = covered();
        world.runs[0].run_attempt = 2;
        world.runs[0].status = status;
        if (status === 'completed') {
          for (const job of world.jobs) job.run_attempt = 2;
          world.jobs[0].conclusion = 'failure';
        }
        const result = checkCoverage(covered(), { retry: { mutation, world } });
        expect(result.stagedStatus, result.log).toBe(0);
        expect(result.status, result.log).toBe(1);
        expect(result.log).toContain('::error::Main coverage for');
        expect(result.writes).toEqual([]);
      }
    },
  );

  it.each(mutations)('$mode $step: an exact green rerun still permits the write', (mutation) => {
    const world = covered();
    world.runs[0].run_attempt = 2;
    for (const job of world.jobs) job.run_attempt = 2;
    const result = checkCoverage(covered(), { retry: { mutation, world } });
    expect(result.stagedStatus, result.log).toBe(0);
    expect(result.status, result.log).toBe(0);
    expect(result.writes).toHaveLength(mutation.writes.length);
    for (const [index, prefix] of mutation.writes.entries()) {
      expect(result.writes[index].startsWith(prefix)).toBe(true);
    }
    if (mutation.job === 'publish') {
      expect(result.writes[0].includes('--tag next')).toBe(mutation.mode === 'rc');
    }
  });
});

describe.runIf(canRun)('exact-source fallback when the normal run never provided coverage', () => {
  const legacy = mutations[6];
  const stable = mutations[4];

  it('lets an admitted legacy ancestor publish only after the pinned source passes coverage', () => {
    const world = { runs: [], jobs: [] };
    const retry = { mutation: legacy, world };
    const missing = checkCoverage(world, { retry });
    expect(missing.stagedStatus, missing.log).toBe(0);
    expect(missing.status, missing.log).toBe(1);
    expect(missing.writes).toEqual([]);

    const result = checkCoverage(world, { retry, runLocalCoverage: true });
    expect(result.status, result.log).toBe(0);
    expect(result.coverageSha).toBe(commit);
    expect(result.writes).toEqual([
      'local coverage ' + commit,
      expect.stringMatching(/^npm publish /),
    ]);
  });

  it('recovers B when A was running and C displaced pending B before any CI jobs', () => {
    const ci = readWorkflow('ci.yml');
    expect(ci).toContain('group: ci-${{ github.ref }}');
    expect(ci).toContain("cancel-in-progress: ${{ github.event_name == 'pull_request' }}");
    const world = {
      runs: [
        { ...ciRun(older), status: 'in_progress', head_sha: wrongRevision },
        { ...ciRun(latest), conclusion: 'cancelled' },
        { ...ciRun(latest + 1), status: 'queued', head_sha: wrongRevision },
      ],
      jobs: [],
    };
    const result = checkCoverage(world, {
      retry: { mutation: stable, world },
      runLocalCoverage: true,
    });
    expect(result.status, result.log).toBe(0);
    expect(result.coverageSha).toBe(commit);
    expect(result.writes).toEqual([
      'local coverage ' + commit,
      expect.stringMatching(/^npm publish /),
    ]);
  });

  it('allows an older successful legacy run without a tree witness through exact-source coverage', () => {
    const world = covered();
    world.jobs.pop();
    const result = checkCoverage(world, {
      retry: { mutation: legacy, world },
      runLocalCoverage: true,
    });
    expect(result.status, result.log).toBe(0);
    expect(result.coverageSha).toBe(commit);
  });

  it('a new exact coverage failure blocks a previously covered legacy fallback', () => {
    const absent = { runs: [], jobs: [] };
    const world = covered();
    world.jobs[0].conclusion = 'failure';
    const result = checkCoverage(absent, {
      retry: { mutation: legacy, world },
      runLocalCoverage: true,
    });
    expect(result.coverageSha).toBe(commit);
    expect(result.status, result.log).toBe(1);
    expect(result.writes).toEqual(['local coverage ' + commit]);
  });

  it('an empty cancelled attempt cannot hide an earlier attempt', () => {
    const later = { ...ciRun(latest), run_attempt: 2, conclusion: 'cancelled' };
    const result = checkCoverage({ runs: [later], jobs: [] }, { runLocalCoverage: true });
    expect(result.status, result.log).toBe(1);
    expect(result.coverageSha).toBe('');
    expect(result.writes).toEqual([]);
  });
});

it('binds the independent read-only gate to the plan in both publishing modes', () => {
  expect(needsOf(gate)).toEqual(['hold', 'plan']);
  expect(gate).toContain("needs.hold.result == 'success'");
  expect(gate).toContain(
    "(needs.plan.outputs.mode == 'publish' || needs.plan.outputs.mode == 'rc')",
  );
  expect(gate).toContain('SHA: ${{ needs.plan.outputs.sha }}');
  expect(gate).toContain('run: ' + check + ' preflight 3000');
  expect(gate).not.toMatch(/: write\b|continue-on-error/);
  for (const id of ['main-coverage', 'release', 'publish']) {
    const job = jobBlock(publish, id);
    const checkout = stepsOf(job).find((step) => step.includes('sparse-checkout: /' + policy));
    expect(checkout).toContain('ref: ${{ github.workflow_sha }}');
    expect(checkout).toContain('path: .release-policy');
    expect(checkout).toContain('persist-credentials: false');
    expect(job).toMatch(/^ {6}actions: read\b/m);
  }
});
