import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import {
  jobBlock,
  jobIds,
  needsOf,
  readWorkflow,
  runScript,
  stepKey,
  stepsOf,
} from '../helpers/workflowText';

const ci = readWorkflow('ci.yml');
const release = readWorkflow('publish.yml');
const file = 'tested-tree-observation.yml';
const advisory = readWorkflow(file);
const producer = 'produce-tested-tree-receipt';
const observer = 'observe-tested-tree-receipt';

describe('advisory tested-tree receipt', () => {
  it('keeps both receipt jobs out of required CI and production release evidence', () => {
    expect(jobIds(advisory)).toEqual([producer, observer]);
    expect(needsOf(jobBlock(advisory, observer))).toEqual([producer]);
    for (const id of jobIds(advisory)) {
      expect(jobIds(ci)).not.toContain(id);
      expect(jobIds(release)).not.toContain(id);
    }
    expect(stepsOf(jobBlock(ci, 'tested-tree')).map((step) => stepKey(step, 'name'))).not.toContain(
      'Upload tested-tree receipt',
    );
    expect([ci, release].join('\n')).not.toMatch(
      /tested-tree-observation\.yml|scripts\/release-evidence\//,
    );
    expect(advisory).not.toMatch(/: write|^ {4}outputs:/m);
    expect(jobBlock(advisory, producer)).toContain(
      'github.event.pull_request.head.repo.id == github.event.repository.id',
    );
    expect(jobBlock(advisory, producer)).toContain('timeout-minutes: 5');
  });

  const canRunBash = Boolean(process.env.CI) || spawnSync('bash', ['--version']).status === 0;
  it.runIf(canRunBash)('a missing upload digest fails only the separate producer contract', () => {
    const step = stepsOf(jobBlock(advisory, producer)).find(
      (candidate) => stepKey(candidate, 'name') === 'Bind tested-tree upload',
    );
    if (!step) throw new Error('No receipt binding step');
    const args = ['-eo', 'pipefail', '-c', runScript(step)];
    const env = {
      PATH: process.env.PATH,
      GITHUB_RUN_ID: '501',
      GITHUB_RUN_ATTEMPT: '2',
      RECEIPT_ID: '38',
      RECEIPT_DIGEST: 'a'.repeat(64),
    };
    const passing = spawnSync('bash', args, { env, encoding: 'utf8' });
    expect(passing.status).toBe(0);
    expect(passing.stdout).toBe(
      'agentfootprint-tested-tree-upload-v1 501 2 38 sha256:' + env.RECEIPT_DIGEST + '\n',
    );
    const failing = spawnSync('bash', args, {
      env: { ...env, RECEIPT_DIGEST: '' },
      encoding: 'utf8',
    });
    expect(failing.status).toBe(1);
    expect(failing.stdout).toBe('');
  });
});
