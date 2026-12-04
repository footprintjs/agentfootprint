import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { jobBlock, readWorkflow, runScript, stepKey, stepsOf } from '../helpers/workflowText';

const workflow = readWorkflow('publish.yml');
const plan = stepsOf(jobBlock(workflow, 'plan')).find((step) => stepKey(step, 'id') === 'plan');
if (!plan) throw new Error('Missing Release plan');
const script = readFileSync(
  new URL('../../scripts/release-publish-source.sh', import.meta.url),
  'utf8',
);
const repo = 'footprintjs/agentfootprint';

const canRun =
  Boolean(process.env.CI) ||
  ['bash', 'git', 'jq'].every((tool) => spawnSync(tool, ['--version']).status === 0);

type Fixture = {
  tooling?: boolean;
  tagged?: boolean;
  rc?: boolean;
  untrusted?: 'wrong-branch' | 'foreign-fork' | 'missing' | 'duplicate';
};

function runPlan(fixture: Fixture = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'af-release-source-'));
  try {
    const file = (name: string) => join(dir, name);
    const run = (command: string, args: string[], extra: Record<string, string> = {}) =>
      spawnSync(command, args, {
        cwd: dir,
        encoding: 'utf8',
        timeout: 8_000,
        env: {
          PATH: `${dir}:${process.env.PATH ?? ''}`,
          GIT_CONFIG_NOSYSTEM: '1',
          GIT_CONFIG_GLOBAL: '/dev/null',
          GIT_AUTHOR_NAME: 'Release fixture',
          GIT_AUTHOR_EMAIL: 'fixture@example.test',
          GIT_COMMITTER_NAME: 'Release fixture',
          GIT_COMMITTER_EMAIL: 'fixture@example.test',
          GITHUB_OUTPUT: file('outputs'),
          GITHUB_STEP_SUMMARY: file('summary'),
          RUNNER_TEMP: dir,
          REPO: repo,
          BUMP: 'auto',
          RC: String(fixture.rc ?? false),
          EVENT_NAME: 'push',
          APPROVED_PROPOSAL: '',
          GH_RESPONSE: file('response.json'),
          ...extra,
        },
      });
    const git = (...args: string[]) => {
      const result = run('git', args);
      if (result.status !== 0) throw new Error(result.stderr);
      return result.stdout.trim();
    };
    const commit = (message: string) => {
      git('add', '--all');
      git('commit', '-m', message);
      return git('rev-parse', 'HEAD');
    };
    git('init', '-b', 'main');
    git('remote', 'add', 'origin', dir);
    mkdirSync(file('scripts'));
    mkdirSync(file('.changes'));
    writeFileSync(file('scripts/release-publish-source.sh'), script);
    writeFileSync(
      file('scripts/changes.mjs'),
      "if (process.argv[2] === 'candidate') console.log('3.0.0-rc.1');\n",
    );
    writeFileSync(file('package.json'), '{"version":"1.0.0"}\n');
    commit('previous version');
    writeFileSync(file('package.json'), '{"version":"2.0.0"}\n');
    const source = commit('approved release');
    let tip = source;
    if (fixture.tooling !== false) {
      writeFileSync(file('tooling.txt'), 'A tooling-only commit after the release landed.');
      // Even a same-version manifest edit must leave the release on its own tree.
      writeFileSync(file('package.json'), '{"version":"2.0.0","description":"later metadata"}\n');
      tip = commit('release gate tooling');
    }
    if (fixture.tagged) git('tag', 'v2.0.0', source);
    const pr = {
      merge_commit_sha: source,
      merged_at: '2026-12-04T00:00:00Z',
      base: { ref: 'main', repo: { full_name: repo } },
      head: {
        ref: fixture.untrusted === 'wrong-branch' ? 'other' : 'release/next',
        repo: { full_name: fixture.untrusted === 'foreign-fork' ? 'foreign/agentfootprint' : repo },
      },
    };
    const approvals = [];
    if (fixture.untrusted !== 'missing') approvals.push(pr);
    if (fixture.untrusted === 'duplicate') approvals.push(pr);
    writeFileSync(file('response.json'), JSON.stringify([approvals]));
    writeFileSync(file('outputs'), '');
    writeFileSync(
      file('gh'),
      `#!/usr/bin/env bash
[ "$*" = "api --method GET --paginate --slurp repos/$REPO/commits/$EXPECTED_SOURCE/pulls?per_page=100" ] || exit 1
cat "$GH_RESPONSE"
`,
      { mode: 0o755 },
    );
    const result = run('bash', ['-eo', 'pipefail', '-c', runScript(plan)], {
      EXPECTED_SOURCE: source,
    });
    return {
      result,
      output: readFileSync(file('outputs'), 'utf8').trim().split('\n'),
      source,
      tip,
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe.runIf(canRun)('Release plan stable source selection', () => {
  it('publishes the commit that changed the version on main', () => {
    const { result, output, source } = runPlan({ tooling: false });
    expect(result.status, result.stderr).toBe(0);
    expect(output).toEqual(['version=2.0.0', `sha=${source}`, 'mode=publish']);
  });

  it('publishes the older approved source after same-version tooling changes', () => {
    const { result, output, source, tip } = runPlan();
    expect(source).not.toBe(tip);
    expect(result.status, result.stderr).toBe(0);
    expect(output).toEqual(['version=2.0.0', `sha=${source}`, 'mode=publish']);
  });

  it.each(['wrong-branch', 'foreign-fork', 'missing', 'duplicate'] as const)(
    'refuses an older source when release PR evidence is %s',
    (untrusted) => {
      const { result, output } = runPlan({ untrusted });
      expect(result.status).toBe(1);
      expect(result.stdout).toContain('Could not bind the untagged version');
      expect(output).not.toContain('mode=publish');
    },
  );

  it.each([false, true])('keeps the current main tip for tagged planning with RC=%s', (rc) => {
    const { result, output, tip } = runPlan({ tagged: true, rc });
    expect(result.status, result.stderr).toBe(0);
    expect(output).toContain(`sha=${tip}`);
    expect(output).toContain(rc ? 'mode=rc' : 'mode=none');
  });
});
