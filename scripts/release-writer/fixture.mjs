import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { digest, releaseApp, releaseOperator } from './github.mjs';

const source = fileURLToPath(new URL('./', import.meta.url));
const ref = 'refs/heads/release/next';
const empty = '0'.repeat(40);
// Scripted GitHub boundary. The runner sees the actual Git refs in a local bare remote.
const github = String.raw`#!/NODE
const fs = require('node:fs'), cp = require('node:child_process');
const args = process.argv.slice(2), data = JSON.parse(fs.readFileSync(process.env.FIXTURE_STATE));
const out = value => process.stdout.write(JSON.stringify(value));
const save = () => fs.writeFileSync(process.env.FIXTURE_STATE, JSON.stringify(data));
const ref = name => cp.execFileSync('/usr/bin/git', ['--git-dir', process.env.FIXTURE_REMOTE, 'rev-parse', name], {encoding:'utf8'}).trim();
const head = () => ref('refs/heads/release/next');
const open = () => {
  if (!data.open) return [];
  return [{ ...data.open, head: {...data.open.head, sha:data.fixedHead || head()} }];
};
if (args[0] !== 'api') process.exit(91);
const endpoint = args[args.indexOf('--method') >= 0 ? 3 : args.length - 1];
if (args.includes('POST')) {
  let body = JSON.parse(fs.readFileSync(0,'utf8'));
  fs.appendFileSync(process.env.FIXTURE_WRITES, JSON.stringify(['create', body, head()])+'\n');
  if (body.base !== 'main' || body.head !== 'release/next' || data.open) process.exit(92);
  if (data.create === 'lost') process.exit(1);
  data.open = data.row;
  save();
  if (data.create === 'lost-visible') process.exit(1);
  const result = open()[0];
  if (data.create === 'wrong-head') result.head.sha = ref('refs/heads/main');
  out(result);
} else if (endpoint.endsWith('pulls?per_page=100&base=main&state=open&head=fixture%3Arelease%2Fnext')) {
  out([open()]);
} else if (endpoint.endsWith('pulls?per_page=100&base=main&state=closed&head=fixture%3Arelease%2Fnext')) {
  out([data.closed]);
} else if (endpoint.includes('/reviews?')) {
  fs.appendFileSync(process.env.FIXTURE_READS, 'review\n');
  out([data.reviews]);
} else if (endpoint.endsWith('/zip')) {
  process.stdout.write(fs.readFileSync(data.archive.path));
} else if (endpoint.endsWith('actions/artifacts/51')) {
  out(data.archive.metadata);
} else if (endpoint.endsWith('actions/runs/50')) {
  out(data.run);
} else if (endpoint.endsWith('actions/runs/50/artifacts?name=release-writer-intent')) {
  out(data.artifacts);
} else if (endpoint.endsWith('actions/runs/50/attempts/1/jobs?per_page=100')) {
  out(data.jobs);
} else {
  process.stderr.write('Unexpected fixture API endpoint ' + endpoint);
  process.exit(93);
}
`;
const gitShim = String.raw`#!/bin/sh
for word in "$@"; do
  if [ "$word" = push ]; then
    printf '["push"]\n' >> "$FIXTURE_WRITES"
    if [ "$FIXTURE_RACE" = delete ]; then
      /usr/bin/git --git-dir="$FIXTURE_REMOTE" update-ref -d refs/heads/release/next || exit 95
    elif [ -n "$FIXTURE_RACE" ]; then
      /usr/bin/git --git-dir="$FIXTURE_REMOTE" update-ref refs/heads/release/next "$FIXTURE_RACE" || exit 95
    fi
    break
  fi
done
exec /usr/bin/git "$@"
`;

export function fixture(t) {
  const root = mkdtempSync(join(os.tmpdir(), 'release-writer-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const remote = join(root, 'origin.git');
  const producer = join(root, 'producer');
  const bin = join(root, 'bin');
  const state = join(root, 'api.json');
  const log = join(root, 'writes');
  const reads = join(root, 'reads');
  mkdirSync(producer);
  mkdirSync(bin);
  writeFileSync(log, '');
  writeFileSync(reads, '');
  for (const [name, script] of [
    ['gh', github],
    ['git', gitShim],
  ]) {
    const path = join(bin, name);
    writeFileSync(path, script.replace('#!/NODE', '#!' + process.execPath));
    chmodSync(path, 0o700);
  }
  const clean = {
    PATH: dirname(process.execPath) + ':/usr/bin:/bin',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_AUTHOR_NAME: 'Fixture',
    GIT_COMMITTER_NAME: 'Fixture',
    GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
    GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
  };
  const git = (dir, ...args) =>
    execFileSync('/usr/bin/git', args, {
      cwd: dir,
      env: clean,
      encoding: 'utf8',
      timeout: 8_000,
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  git(root, 'init', '--bare', remote);
  git(producer, '-c', 'init.defaultBranch=main', 'init');
  git(producer, 'remote', 'add', 'origin', remote);
  function redoVersion(version) {
    for (const filename of ['package.json', 'package-lock.json']) {
      writeFileSync(
        join(producer, filename),
        JSON.stringify({ name: 'fixture-agent', version }, null, 2) + '\n',
      );
    }
  }
  redoVersion('13.9.0');
  writeFileSync(join(producer, 'source'), 'initial main\n');
  git(producer, 'add', '-A');
  git(producer, 'commit', '-m', 'Initial main');
  git(producer, 'push', 'origin', 'main');
  const row = {
    number: 101,
    state: 'open',
    user: releaseApp,
    base: { ref: 'main', repo: { id: 22 } },
    head: { ref: 'release/next', repo: { id: 22 } },
  };
  const api = (changes) => {
    const next = { ...JSON.parse(readFileSync(state)), ...changes };
    writeFileSync(state, JSON.stringify(next));
    return next;
  };
  writeFileSync(state, JSON.stringify({ row, open: null, closed: [], reviews: [] }));
  const get = (name) => git(remote, 'rev-parse', '--verify', name);
  function makePreparation(
    version = '14.0.0',
    { malformed = false, notes = 'Release notes' } = {},
  ) {
    const base = get('refs/heads/main');
    git(producer, 'fetch', '--no-tags', 'origin', 'main');
    git(producer, 'checkout', '-B', 'release/next', base);
    redoVersion(version);
    writeFileSync(join(producer, 'notes'), notes + '\n');
    git(producer, 'add', '-A');
    git(producer, 'commit', '-m', 'Prepare ' + version);
    if (malformed) git(producer, 'commit', '--allow-empty', '-m', 'Unexpected extra commit');
    const head = git(producer, 'rev-parse', 'HEAD');
    const dir = mkdtempSync(join(root, 'inputs-'));
    git(producer, 'bundle', 'create', join(dir, 'release.bundle'), base + '..release/next');
    writeFileSync(join(dir, 'notes.md'), notes + '\n');
    return { dir, base, head, version };
  }
  function nextMain(label = 'updated source') {
    git(producer, 'fetch', 'origin', 'main');
    git(producer, 'checkout', '-B', 'main', 'origin/main');
    writeFileSync(join(producer, 'source'), label + '\n');
    git(producer, 'add', '-A');
    git(producer, 'commit', '-m', label);
    git(producer, 'push', 'origin', 'main');
    return get('refs/heads/main');
  }
  function landing() {
    const old = get(ref);
    const base = get('refs/heads/main');
    const version = JSON.parse(git(remote, 'show', old + ':package.json')).version;
    const landed = git(
      remote,
      'commit-tree',
      get(old + '^{tree}'),
      '-p',
      base,
      '-m',
      'Exact squash',
    );
    git(remote, 'update-ref', 'refs/heads/main', landed, base);
    git(remote, 'update-ref', 'refs/tags/v' + version, landed);
    api({
      open: null,
      closed: [
        {
          ...row,
          state: 'closed',
          head: { ...row.head, sha: old },
          merged_at: 'date',
          merge_commit_sha: landed,
        },
      ],
    });
    return { old, landed };
  }
  function writer(input, options = {}) {
    const runner = mkdtempSync(join(root, 'runner-'));
    git(root, 'clone', remote, runner);
    git(runner, 'checkout', '--detach', input.base);
    const tmp = join(runner, 'tmp');
    const outputs = join(runner, 'outputs');
    mkdirSync(tmp);
    cpSync(input.dir, join(tmp, 'release-pr'), { recursive: true });
    function invoke(phase, extra = {}) {
      const result = spawnSync(process.execPath, [join(source, 'run.mjs'), phase], {
        cwd: runner,
        timeout: 12_000,
        encoding: 'utf8',
        env: {
          ...clean,
          PATH: bin + ':' + clean.PATH,
          FIXTURE_REMOTE: remote,
          FIXTURE_STATE: state,
          FIXTURE_WRITES: log,
          FIXTURE_READS: reads,
          GITHUB_REPOSITORY: 'fixture/agent',
          GITHUB_REPOSITORY_ID: '22',
          GITHUB_REF: 'refs/heads/main',
          GITHUB_EVENT_NAME: 'push',
          GITHUB_ACTOR_ID: releaseOperator,
          GITHUB_RUN_ID: '50',
          GITHUB_RUN_ATTEMPT: '1',
          GITHUB_WORKFLOW_SHA: input.base,
          GITHUB_OUTPUT: outputs,
          RUNNER_TEMP: tmp,
          BASE: input.base,
          VERSION: input.version,
          ...options,
          ...extra,
        },
      });
      assert.ifError(result.error);
      assert.equal(result.signal, null);
      return result;
    }
    const output = (key) =>
      readFileSync(outputs, 'utf8')
        .split('\n')
        .find((line) => line.startsWith(key + '='))
        ?.slice(key.length + 1);
    return {
      runner,
      dir: join(tmp, 'release-writer'),
      plan: () => invoke('plan'),
      output,
      apply: (extra = {}) =>
        invoke('apply', {
          APP_SLUG: 'agentfootprint-release',
          VALIDATED_INTENT: output('intent'),
          ...extra,
        }),
    };
  }
  function artifact(w, base, tweak = {}) {
    const zip = join(w.runner, 'plan.zip');
    execFileSync('zip', ['-q', zip, 'intent.json', 'notes.md', 'proposal.bundle'], {
      cwd: w.dir,
      env: clean,
    });
    const fileDigest = digest(readFileSync(zip));
    api({
      archive: {
        path: zip,
        metadata: {
          id: 51,
          name: 'release-writer-intent',
          expired: false,
          digest: 'sha256:' + fileDigest,
          workflow_run: {
            id: 50,
            head_sha: base,
            repository_id: 22,
            head_repository_id: 22,
            ...tweak.origin,
          },
        },
      },
      run: {
        id: 50,
        path: '.github/workflows/publish.yml',
        head_branch: 'main',
        head_sha: base,
        repository: { id: 22 },
        head_repository: { id: 22 },
        event: 'push',
        conclusion: 'success',
        run_attempt: 1,
        ...tweak.run,
      },
      artifacts: tweak.artifacts ?? { total_count: 1, artifacts: [{ id: 51 }] },
      jobs: {
        jobs: [
          {
            name: 'release-pr',
            conclusion: 'success',
            steps: [{ name: 'Retain exact release intent', conclusion: 'success' }],
          },
        ],
      },
    });
    return '50:51:' + fileDigest + ':' + digest(readFileSync(join(w.dir, 'intent.json')));
  }

  return {
    artifact,
    api,
    get,
    git,
    landing,
    makePreparation,
    nextMain,
    producer,
    remote,
    root,
    row,
    writer,
    ref,
    empty,
    writes: () => readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse),
    clearWrites: () => writeFileSync(log, ''),
  };
}
