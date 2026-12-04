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
const tagCheck = 'scripts/release-tag-source.sh';
const script = readFileSync(new URL('../../' + policy, import.meta.url), 'utf8');
const check = 'bash "$GITHUB_WORKSPACE/.release-policy/' + policy + '"';
const repo = 'footprintjs/agentfootprint';
const commit = '1'.repeat(40);
const tree = '2'.repeat(40);
const wrongRevision = '3'.repeat(40);
const older = 701;
const latest = 702;
const githubTree = '4'.repeat(40);
const workflowsTree = '5'.repeat(40);
const auditedWorkflow = '5b7aa43b4e33173bd133b6a5910f6665918b6de5';
const unresolvedTree = 'tested tree ${{ steps.tree.outputs.hash }}';

function ciRun(id: number) {
  return {
    id,
    path: '.github/workflows/ci.yml',
    workflow_id: 247073236,
    repository: { full_name: repo },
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
    workflow: { sha: auditedWorkflow, mode: '100644', type: 'blob' },
    truncatedTree: false,
    jobs: [
      ciJob('coverage'),
      ciJob('tested-tree', [{ name: 'tested tree ' + tree, conclusion: 'success' }]),
    ],
  };
}

type World = Pick<ReturnType<typeof covered>, 'runs' | 'jobs'> &
  Partial<Pick<ReturnType<typeof covered>, 'workflow' | 'truncatedTree'>>;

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
  "repos/$REPO/git/trees/$TREE")
    jq --arg sha "$TREE" --arg entry "$GITHUB_TREE" '{sha:$sha,truncated:.truncatedTree,tree:[
      {path:".github",mode:"040000",type:"tree",sha:$entry}]}' "$WORLD" ;;
  "repos/$REPO/git/trees/$GITHUB_TREE")
    jq -n --arg sha "$GITHUB_TREE" --arg entry "$WORKFLOWS_TREE" '{sha:$sha,truncated:false,tree:[
      {path:"workflows",mode:"040000",type:"tree",sha:$entry}]}' ;;
  "repos/$REPO/git/trees/$WORKFLOWS_TREE")
    jq --arg sha "$WORKFLOWS_TREE" '{sha:$sha,truncated:false,tree:[.workflow + {path:"ci.yml"}]}' "$WORLD" ;;
  "repos/$REPO/git/commits/$SHA") printf '%s\\n' "$TREE" ;;
  "repos/$REPO/actions/workflows/ci.yml/runs?event=push&branch=main&head_sha=$SHA&per_page=100")
    jq '{ workflow_runs: .runs, total_count: (.runs | length) }' "$WORLD" ;;
  "repos/$REPO/actions/runs/702/attempts/"[12]"/jobs?per_page=100")
    jq '{ jobs: .jobs, total_count: (.jobs | length) }' "$WORLD" || exit 1
    if [ -f "$DURING_READ" ]; then mv "$DURING_READ" "$WORLD"; fi
    if [ -f "$TAG_DURING_READ" ]; then mv "$TAG_DURING_READ" "$REMOTE_TAG"; fi ;;
  "repos/$REPO/actions/runs/701/attempts/1/jobs?per_page=100")
    jq --argjson run 701 '{ jobs: [.jobs[] | .run_id = $run], total_count: (.jobs | length) }' "$OLDER" ;;
  *) exit 1 ;;
esac
`;

const fakeGit = `#!/usr/bin/env bash
if [ "$1" = -C ]; then
  [ "$2" = "$GITHUB_WORKSPACE" ] || exit 95
  shift 2
fi
case "$1" in
  ls-remote)
    [ -s "$REMOTE_TAG" ] || exit 2
    printf '%s\trefs/tags/v%s\n' "$(cat "$REMOTE_TAG")" "$VERSION" ;;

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
  remoteTag?: string;
  tagDuringWrite?: string;
  duringWriteRead?: World;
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
    writeFileSync(
      file('.release-policy/' + tagCheck),
      readFileSync(new URL('../../' + tagCheck, import.meta.url)),
    );
    writeFileSync(
      file('remote-tag'),
      updates.remoteTag ?? (updates.retry?.mutation.step === 'Tag' ? '' : commit),
    );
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
          GITHUB_TREE: githubTree,
          WORKFLOWS_TREE: workflowsTree,
          GH_TOKEN: 'fixture-token',
          EVENT_NAME: updates.retry?.mutation.mode === 'legacy' ? 'release' : 'push',
          GITHUB_WORKSPACE: dir,
          GITHUB_STEP_SUMMARY: file('summary'),
          GITHUB_OUTPUT: file('outputs'),
          RUNNER_TEMP: dir,
          VERIFY_DIR: dir,
          INCOMING_DIR: dir,
          VERSION: '20.0.0',
          PLANNED_VERSION: '20.0.0',
          REMOTE_TAG: file('remote-tag'),
          TAG_DURING_READ: file('new-tag'),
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
      if (updates.duringWriteRead)
        writeFileSync(file('rerun.json'), JSON.stringify(updates.duringWriteRead));
      if (updates.tagDuringWrite) writeFileSync(file('new-tag'), updates.tagDuringWrite);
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

describe.runIf(canRun)('Git tree proof when GitHub has not rendered the display name', () => {
  function unrendered(missing = false) {
    const world = covered();
    world.jobs[1].steps = missing ? [] : [{ name: unresolvedTree, conclusion: 'success' }];
    return world;
  }

  it.each([false, true])(
    'accepts the audited workflow when the step name is missing=%s',
    (missing) => {
      const result = checkCoverage(unrendered(missing));
      expect(result.status, result.log).toBe(0);
      expect(result.summary).toContain('pinned CI workflow and Git tree');
      expect(result.calls.filter((call) => call.includes('/git/trees/'))).toHaveLength(3);
    },
  );

  it('accepts a matching rendered refresh after the Git tree reads', () => {
    const result = checkCoverage(unrendered(true), { duringRead: covered() });
    expect(result.status, result.log).toBe(0);
    expect(result.summary).toContain('rendered CI tree step');
    expect(result.calls.filter((call) => call.includes('/jobs?'))).toHaveLength(2);
  });

  it.each(mutations)(
    '$mode $step refuses contradictory proof in the same attempt refresh',
    (mutation) => {
      const wrong = covered();
      wrong.jobs[1].steps[0].name = 'tested tree ' + wrongRevision;
      const result = checkCoverage(covered(), {
        retry: { mutation, world: unrendered(true) },
        duringWriteRead: wrong,
      });
      expect(result.stagedStatus).toBe(0);
      expect(result.status, result.log).toBe(1);
      expect(result.writes).toEqual([]);
    },
  );

  it('preflight refuses contradictory proof in the same attempt refresh', () => {
    const wrong = covered();
    wrong.jobs[1].steps[0].name = 'tested tree ' + wrongRevision;
    const result = checkCoverage(unrendered(true), { duringRead: wrong });
    expect(result.status, result.log).toBe(1);
    expect(result.summary).toBe('');
  });

  const refusals: Array<[string, (world: ReturnType<typeof covered>) => void]> = [
    [
      'workflow blob differs',
      (world) => {
        world.workflow.sha = wrongRevision;
      },
    ],
    [
      'the workflow entry is a symlink',
      (world) => {
        world.workflow.mode = '120000';
      },
    ],
    [
      'the commit tree response is truncated',
      (world) => {
        world.truncatedTree = true;
      },
    ],
    [
      'the workflow ID differs',
      (world) => {
        world.runs[0].workflow_id = 123;
      },
    ],
    [
      'the workflow path differs',
      (world) => {
        world.runs[0].path = '.github/workflows/ci-other.yml';
      },
    ],
    [
      'the run repository differs',
      (world) => {
        world.runs[0].repository.full_name = 'other/agentfootprint';
      },
    ],
    [
      'the overall attempt did not succeed',
      (world) => {
        world.runs[0].conclusion = 'cancelled';
      },
    ],
    [
      'coverage failed',
      (world) => {
        world.jobs[0].conclusion = 'failure';
      },
    ],
    [
      'the tree job failed',
      (world) => {
        world.jobs[1].conclusion = 'failure';
      },
    ],
    [
      'the unrendered step failed',
      (world) => {
        world.jobs[1].steps[0].conclusion = 'failure';
      },
    ],
    [
      'the step names the wrong tree',
      (world) => {
        world.jobs[1].steps[0].name = 'tested tree ' + wrongRevision;
      },
    ],
    [
      'there are contradictory tree steps',
      (world) => {
        world.jobs[1].steps.push({ name: 'tested tree ' + tree, conclusion: 'success' });
      },
    ],
    [
      'the attempt identity is crossed',
      (world) => {
        world.jobs[1].run_attempt = 2;
      },
    ],
    [
      'the SHA is crossed',
      (world) => {
        world.jobs[1].head_sha = wrongRevision;
      },
    ],
  ];

  it.each(refusals)('refuses when %s', (_reason, update) => {
    const world = unrendered();
    update(world);
    const result = checkCoverage(world);
    expect(result.status, result.log).toBe(1);
    expect(result.summary).toBe('');
  });

  it.each(mutations)(
    '$mode $step rechecks the workflow proof immediately before writing',
    (mutation) => {
      const qualified = checkCoverage(covered(), { retry: { mutation, world: unrendered() } });
      expect(qualified.status, qualified.log).toBe(0);
      expect(qualified.writes).toHaveLength(mutation.writes.length);
      expect(qualified.summary).toContain('pinned CI workflow and Git tree');

      const wrong = unrendered();
      wrong.workflow.sha = wrongRevision;
      const refused = checkCoverage(covered(), { retry: { mutation, world: wrong } });
      expect(refused.stagedStatus, refused.log).toBe(0);
      expect(refused.status, refused.log).toBe(1);
      expect(refused.writes).toEqual([]);
    },
  );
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

describe.runIf(canRun)('each publishing boundary verifies the current version tag target', () => {
  it.each(mutations)('$mode $step refuses an existing crossed tag', (mutation) => {
    const result = checkCoverage(covered(), {
      retry: { mutation, world: covered() },
      remoteTag: wrongRevision,
    });
    expect(result.stagedStatus).toBe(0);
    expect(result.status, result.log).toBe(1);
    expect(result.writes).toEqual([]);
    expect(result.log).toContain('tag does not point to the planned commit');
  });

  it.each(mutations)(
    '$mode $step refuses a crossed tag that appears during the CI recheck',
    (mutation) => {
      const result = checkCoverage(covered(), {
        retry: { mutation, world: covered() },
        tagDuringWrite: wrongRevision,
      });
      expect(result.stagedStatus).toBe(0);
      expect(result.status, result.log).toBe(1);
      expect(result.writes).toEqual([]);
    },
  );

  it.each(mutations.filter(({ step }) => step === 'Tag'))(
    '$mode tag remains idempotent for the plan source',
    (mutation) => {
      const result = checkCoverage(covered(), {
        retry: { mutation, world: covered() },
        remoteTag: commit,
      });
      expect(result.status, result.log).toBe(0);
      expect(result.writes).toEqual([]);
    },
  );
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

  it('preserves exact local coverage on an admitted older tag with absent rendered metadata', () => {
    const world = covered();
    world.jobs[1].steps = [];
    world.workflow.sha = wrongRevision;
    const result = checkCoverage(world, {
      retry: { mutation: legacy, world },
      runLocalCoverage: true,
    });
    expect(result.status, result.log).toBe(0);
    expect(result.coverageSha).toBe(commit);
    expect(result.writes).toEqual([
      'local coverage ' + commit,
      expect.stringMatching(/^npm publish /),
    ]);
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
    const checkout = stepsOf(job).find((step) => step.includes('/' + policy));
    if (id !== 'main-coverage') expect(checkout).toContain('/' + tagCheck);
    expect(checkout).toContain('ref: ${{ github.workflow_sha }}');
    expect(checkout).toContain('path: .release-policy');
    expect(checkout).toContain('persist-credentials: false');
    expect(job).toMatch(/^ {6}actions: read\b/m);
  }
});
