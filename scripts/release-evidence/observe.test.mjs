import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { observeTestedTree } from './observe.mjs';

const repo = 'footprintjs/agentfootprint';
const runId = 46950305898;
const producerJob = 143709345499;
const attempt = 1;
const pr = 616;
const base = '584d626c7c4e903618952b537f95ea07b0bd8399';
const head = '2d1d01e6cb05f6ff5b0847b7759a6e799c958b80';
const checkout = '3714ead188ec2a63cf4e7686f9373bdb7fa03efd';
const tree = '7e2ae625ac9df170267f8d05c03195a639810efb';
const path = '.github/workflows/tested-tree-observation.yml';
const artifactId = 51;
const repository = { id: 42, full_name: repo };
const name = 'tested-tree-' + runId + '-' + attempt;
const sha256 = (bytes) => 'sha256:' + createHash('sha256').update(bytes).digest('hex');

function zip(receipt) {
  return execFileSync(
    'python3',
    [
      '-c',
      [
        'import sys, io, zipfile',
        'pending = io.BytesIO()',
        'with zipfile.ZipFile(pending, "w", zipfile.ZIP_DEFLATED) as z:',
        ' z.writestr("tested-tree.json", sys.stdin.buffer.read())',
        'sys.stdout.buffer.write(pending.getvalue())',
      ].join('\n'),
    ],
    { input: JSON.stringify(receipt) },
  );
}

function trial() {
  const input = { repo, repositoryId: '42', runId, attempt, pr, base, head, checkout, tree };
  const run = {
    id: runId,
    run_attempt: 1,
    workflow_id: 194003,
    path,
    event: 'pull_request',
    head_sha: head,
    repository,
    head_repository: repository,
    status: 'in_progress',
  };
  const graph = { sha: checkout, parents: [{ sha: base }, { sha: head }], tree: { sha: tree } };
  const producer = {
    id: producerJob,
    name: 'produce-tested-tree-receipt',
    run_id: runId,
    run_attempt: 1,
    head_sha: head,
    status: 'completed',
    conclusion: 'success',
    steps: ['Upload tested-tree receipt', 'Bind tested-tree upload'].map((name, index) => ({
      name,
      number: 5 + index,
      status: 'completed',
      conclusion: 'success',
    })),
  };
  const jobList = {
    total_count: 2,
    jobs: [producer, { name: 'observe-tested-tree-receipt', status: 'in_progress' }],
  };
  const receipt = {
    schema: 1,
    repository: repo,
    run: runId,
    attempt,
    pr,
    head,
    base,
    checkout,
    tree,
  };
  const originalBytes = zip(receipt);
  const archive = { bytes: originalBytes, failLog: false, duplicateMarker: false };
  const artifact = {
    id: artifactId,
    name,
    expired: false,
    size_in_bytes: originalBytes.length,
    digest: sha256(originalBytes),
    workflow_run: { id: runId, head_sha: head, repository_id: 42, head_repository_id: 42 },
  };
  const upload = { id: artifactId, digest: artifact.digest, attempt };
  const list = { total_count: 1, artifacts: [{ id: artifactId }] };
  const data = new Map([
    ['actions/runs/' + runId, run],
    ['actions/runs/' + runId + '/attempts/1/jobs?per_page=100', jobList],
    ['actions/runs/' + runId + '/artifacts?per_page=100&name=' + name, list],
    ['actions/artifacts/' + artifactId, artifact],
    ['git/commits/' + checkout, graph],
  ]);
  const api = {
    json(key) {
      assert.ok(data.has(key), key);
      return data.get(key);
    },
    jobLogs(id, cap) {
      assert.equal(id, producerJob);
      assert.equal(cap, 64 * 1024);
      if (archive.failLog) throw new Error('job log unavailable');
      const marker =
        '2026-12-02T19:19:09.6231506Z agentfootprint-tested-tree-upload-v1 ' +
        [runId, upload.attempt, upload.id, upload.digest].join(' ');
      return Buffer.from(archive.duplicateMarker ? marker + '\n' + marker : marker);
    },
    artifact(id, cap) {
      assert.equal(id, artifactId);
      assert.equal(cap, 32 * 1024);
      return archive.bytes;
    },
  };
  return {
    input,
    api,
    producer,
    graph,
    jobList,
    artifact,
    upload,
    archive,
    run,
    alterReceipt(changes) {
      archive.bytes = zip({ ...receipt, ...changes });
      artifact.digest = upload.digest = sha256(archive.bytes);
      artifact.size_in_bytes = archive.bytes.length;
    },
  };
}

test('a completed isolated producer can be verified while the CI run is still in progress', () => {
  const t = trial();
  assert.deepEqual(observeTestedTree(t.input, t.api), {
    runId,
    attempt,
    pr,
    producerJob,
    artifactId,
    archiveSha256: t.artifact.digest,
    checkout,
    parents: [base, head],
    tree,
  });
});

for (const [caseName, mutate, reason] of [
  [
    'another workflow',
    (t) => {
      t.run.path = '.github/workflows/ci.yml';
    },
    /workflow run/,
  ],
  [
    'different attempt from this run',
    (t) => {
      t.run.run_attempt++;
    },
    /workflow run/,
  ],
  [
    'ambiguous producer job',
    (t) => {
      t.jobList.jobs.push(t.producer);
      t.jobList.total_count++;
    },
    /one successful/,
  ],
  [
    'upload failure',
    (t) => {
      t.producer.conclusion = 'failure';
    },
    /one successful receipt producer/,
  ],
  [
    'producer timeout',
    (t) => {
      t.producer.conclusion = 'timed_out';
    },
    /one successful receipt producer/,
  ],
  [
    'wrong producer attempt',
    (t) => {
      t.producer.run_attempt++;
    },
    /proof job identity/,
  ],
  [
    'binding before upload',
    (t) => {
      t.producer.steps[1].number = 4;
    },
    /upload binding step/,
  ],
  [
    'job logs unavailable',
    (t) => {
      t.archive.failLog = true;
    },
    /job log unavailable/,
  ],
  [
    'duplicate stdout markers',
    (t) => {
      t.archive.duplicateMarker = true;
    },
    /log marker/,
  ],
  [
    'crossed artifact identity',
    (t) => {
      t.upload.id++;
    },
    /receipt ID differs/,
  ],
  [
    'crossed artifact digest',
    (t) => {
      t.upload.digest = 'sha256:' + '0'.repeat(64);
    },
    /receipt digest differs/,
  ],
  [
    'crossed archive bytes',
    (t) => {
      t.archive.bytes = Buffer.from('other archive');
    },
    /downloaded CI receipt digest/,
  ],
  [
    'crossed receipt tree',
    (t) => {
      t.alterReceipt({ tree: '0'.repeat(40) });
    },
    /exact pull request/,
  ],
  [
    'crossed PR',
    (t) => {
      t.alterReceipt({ pr: pr + 1 });
    },
    /exact pull request/,
  ],
  [
    'crossed ordered parents',
    (t) => {
      t.graph.parents.reverse();
    },
    /ordered parents and tree/,
  ],
  [
    'crossed checkout tree',
    (t) => {
      t.graph.tree.sha = '0'.repeat(40);
    },
    /ordered parents and tree/,
  ],
]) {
  test('reports unavailable for ' + caseName, () => {
    const t = trial();
    mutate(t);
    assert.throws(() => observeTestedTree(t.input, t.api), reason);
  });
}
