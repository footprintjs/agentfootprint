import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { positiveId } from './github.mjs';

const receiptScript = fileURLToPath(new URL('./receipt.py', import.meta.url));
const archiveLimit = 32 * 1024;
const digested = (bytes) => 'sha256:' + createHash('sha256').update(bytes).digest('hex');

export function requireProof(condition, reason) {
  if (!condition) throw new Error(reason);
}

export function uploadIdentity(api, run, job) {
  requireProof(
    positiveId(job.id) &&
      job.run_id === run.id &&
      job.run_attempt === run.run_attempt &&
      job.head_sha === run.head_sha &&
      job.status === 'completed',
    'the selected CI proof job identity differs',
  );
  const upload = successfulStep(job, 'Upload tested-tree receipt');
  requireProof(upload, 'the selected CI proof job did not upload its receipt');
  const binding = successfulStep(job, 'Bind tested-tree upload');
  requireProof(
    binding && binding.number > upload.number,
    'the selected CI proof job did not complete its upload binding step',
  );
  // This endpoint is scoped to the isolated job, not the run's artifact list.
  // Require one stdout marker. Runner command echoes and older logs lack it.
  const marker =
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z agentfootprint-tested-tree-upload-v1 (.*)\r?$/gm;
  const rows = [
    ...api
      .jobLogs(job.id, 64 * 1024)
      .toString('utf8')
      .matchAll(marker),
  ];
  const fields = rows[0]?.[1].match(/^([1-9]\d*) ([1-9]\d*) ([1-9]\d*) (sha256:[a-f0-9]{64})$/);
  const id = Number(fields?.[3]);
  requireProof(
    rows.length === 1 &&
      fields?.[1] === String(run.id) &&
      fields[2] === String(run.run_attempt) &&
      positiveId(id),
    'the isolated CI job upload log marker is missing, ambiguous or invalid',
  );
  return { id, digest: fields[4] };
}

function successfulStep(job, name) {
  const steps = job.steps?.filter((step) => step.name === name);
  const step = steps?.[0];
  if (
    steps?.length === 1 &&
    step.status === 'completed' &&
    step.conclusion === 'success' &&
    positiveId(step.number)
  )
    return step;
}

export function readUploadReceipt(api, run, repositoryId, uploaded) {
  const { id, run_attempt: attempt, head_sha: head } = run;
  const name = 'tested-tree-' + id + '-' + attempt;
  const named = api.json('actions/runs/' + id + '/artifacts?per_page=100&name=' + name);
  const artifactId = named.artifacts?.[0]?.id;
  requireProof(
    named.total_count === 1 && named.artifacts?.length === 1 && positiveId(artifactId),
    'CI did not upload one receipt for the selected attempt',
  );
  requireProof(artifactId === uploaded.id, 'CI receipt ID differs from the isolated upload');
  const artifact = api.json('actions/artifacts/' + artifactId);
  const origin = artifact.workflow_run;
  requireProof(
    artifact.id === artifactId &&
      artifact.name === name &&
      artifact.expired === false &&
      positiveId(artifact.size_in_bytes) &&
      artifact.size_in_bytes <= archiveLimit &&
      typeof artifact.digest === 'string' &&
      /^sha256:[0-9a-f]{64}$/.test(artifact.digest) &&
      origin?.id === id &&
      origin.head_sha === head &&
      String(origin.repository_id) === repositoryId &&
      String(origin.head_repository_id) === repositoryId,
    'CI receipt origin or metadata differs',
  );
  requireProof(
    artifact.digest === uploaded.digest,
    'CI receipt digest differs from the isolated upload',
  );
  const bytes = api.artifact(artifactId, archiveLimit);
  requireProof(
    bytes.length <= archiveLimit && digested(bytes) === artifact.digest,
    'downloaded CI receipt digest differs',
  );
  const decoded = execFileSync('python3', [receiptScript], {
    input: bytes,
    timeout: 5_000,
    maxBuffer: 8192,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  return JSON.parse(decoded.toString());
}
