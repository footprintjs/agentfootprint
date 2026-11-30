import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ancestor, git, isOid, verifyLandedTree, zero } from './git.mjs';
import { verifyPublication } from './publication.mjs';

const workflow = '.github/workflows/publish.yml';
export const releaseApp = { id: 350023304, login: 'agentfootprint-release[bot]' };
export const releaseOperator = '755489';
export const artifactName = 'release-writer-intent';
const names = ['intent.json', 'notes.md', 'proposal.bundle'];
export const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const sha256 = /^[0-9a-f]{64}$/;
const number = /^[1-9][0-9]*$/;
const version = /^[0-9]+\.[0-9]+\.[0-9]+$/;
const maximum = 128 * 1024 * 1024;

function exec(command, args) {
  const { PROPOSAL_APP_TOKEN: _appToken, ...readEnvironment } = process.env;
  try {
    return execFileSync(command, args, {
      timeout: 90_000,
      env: readEnvironment,
      maxBuffer: maximum,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch {
    throw new Error(
      command +
        ' ' +
        args[0] +
        ' request failed; inspect the recorded coordinates before any retry',
    );
  }
}
const json = (endpoint) => JSON.parse(exec('gh', ['api', endpoint]).toString());
function pages(endpoint) {
  const result = JSON.parse(exec('gh', ['api', '--paginate', '--slurp', endpoint]).toString());
  if (!Array.isArray(result) || result.some((page) => !Array.isArray(page))) {
    throw new Error('Unrecognized GitHub list response');
  }
  return result.flat();
}
const url = (repo, resource) => 'repos/' + repo + '/' + resource;
const repoId = (row) => String(row?.id);
function samePR(row, ctx) {
  return (
    row?.base?.ref === 'main' &&
    row?.head?.ref === 'release/next' &&
    repoId(row.base.repo) === ctx.repositoryId &&
    repoId(row.head.repo) === ctx.repositoryId &&
    row.user?.id === releaseApp.id &&
    row.user?.login === releaseApp.login &&
    number.test(String(row.number)) &&
    isOid(row.head.sha)
  );
}
function pulls(ctx, state) {
  const head = encodeURIComponent(ctx.repo.split('/')[0] + ':release/next');
  return pages(url(ctx.repo, 'pulls?per_page=100&base=main&state=' + state + '&head=' + head));
}
export function openProposal(ctx, old) {
  const open = pulls(ctx, 'open');
  if (!open.length) return null;
  if (
    open.length !== 1 ||
    !samePR(open[0], ctx) ||
    open[0].state !== 'open' ||
    open[0].head.sha !== old
  ) {
    throw new Error('Open release proposal does not uniquely match the App and exact branch head');
  }
  return open[0];
}
export function reviewStamp(ctx, pr, reviewedHead = pr.head.sha) {
  const reviewed = pages(url(ctx.repo, 'pulls/' + pr.number + '/reviews?per_page=100'));
  if (
    reviewed.some(
      (entry) =>
        !number.test(String(entry.id)) ||
        !isOid(entry.commit_id) ||
        !['APPROVED', 'CHANGES_REQUESTED', 'COMMENTED', 'DISMISSED'].includes(entry.state) ||
        !entry.submitted_at ||
        !number.test(String(entry.user?.id)),
    )
  ) {
    throw new Error('Could not establish an exact release approval snapshot');
  }
  const rows = reviewed
    .filter((entry) => entry.commit_id === reviewedHead)
    .map(({ id, state, submitted_at, user }) => [id, state, submitted_at, user.id])
    .sort((a, b) => a[0] - b[0]);
  return digest(JSON.stringify(rows));
}

export function landedSquash(ctx, base, old) {
  if (old === zero) return null;
  const rows = pulls(ctx, 'closed').filter(
    (row) => row.head?.sha === old && row.merged_at !== null,
  );
  if (
    rows.length !== 1 ||
    rows[0].state !== 'closed' ||
    !rows[0].merged_at ||
    !samePR(rows[0], ctx) ||
    !isOid(rows[0].merge_commit_sha)
  ) {
    throw new Error(
      'Branch has no exact verified merged App proposal; preserve it and reconcile with the operator',
    );
  }
  const landing = rows[0].merge_commit_sha;
  verifyLandedTree(base, old, landing);
  const shipped = JSON.parse(git('show', landing + ':package.json')).version;
  if (!version.test(shipped)) throw new Error('The verified squash has no stable version');
  const tag = 'refs/tags/v' + shipped;
  const tagged = git('ls-remote', '--tags', 'origin', tag, tag + '^{}').split('\n');
  const exact = tagged.filter((line) => line.endsWith('\t' + tag));
  const peeled = tagged.filter((line) => line.endsWith('\t' + tag + '^{}'));
  if (
    exact.length !== 1 ||
    peeled.length > 1 ||
    (peeled[0] ?? exact[0]).split('\t')[0] !== landing
  ) {
    throw new Error('The exact published stable tag does not name the verified squash');
  }
  verifyPublication(ctx, shipped, landing, (resource) => json(url(ctx.repo, resource)));
  return landing;
}
export function createProposal(ctx, plan, body) {
  const request = JSON.stringify({
    base: 'main',
    head: 'release/next',
    title: 'chore: release v' + plan.version,
    body,
  });
  let row;
  const { PROPOSAL_APP_TOKEN: appToken, ...readEnvironment } = process.env;
  try {
    row = JSON.parse(
      execFileSync('gh', ['api', '--method', 'POST', url(ctx.repo, 'pulls'), '--input', '-'], {
        input: request,
        env: { ...readEnvironment, GH_TOKEN: appToken },
        timeout: 30_000,
        maxBuffer: 1024 * 1024,
        stdio: ['pipe', 'pipe', 'pipe'],
      }).toString(),
    );
  } catch {
    throw new Error('PR create outcome is unknown; preserve the branch and reconcile read-only');
  }
  if (!samePR(row, ctx) || row.state !== 'open' || row.head.sha !== plan.head) {
    throw new Error(
      'PR create response did not identify the exact App head; preserve it for reconciliation',
    );
  }
  return row.number;
}

export function readAuthorizedArtifact(ctx, selector, directory) {
  if (
    ctx.event !== 'workflow_dispatch' ||
    ctx.actorId !== releaseOperator ||
    ctx.attempt !== '1' ||
    ctx.ref !== 'refs/heads/main' ||
    ctx.workflowSha !== ctx.base
  ) {
    throw new Error(
      'Only the release operator can authorize a transition on the exact main workflow',
    );
  }
  const [runId, artifactId, archiveSha, intentSha, extra] = selector.split(':');
  if (
    extra !== undefined ||
    !number.test(runId) ||
    !number.test(artifactId) ||
    !sha256.test(archiveSha ?? '') ||
    !sha256.test(intentSha ?? '')
  ) {
    throw new Error(
      'Expected the exact planning run, artifact, archive SHA-256 and intent SHA-256',
    );
  }
  const artifact = json(url(ctx.repo, 'actions/artifacts/' + artifactId));
  const run = json(url(ctx.repo, 'actions/runs/' + runId));
  const origin = artifact.workflow_run;
  if (
    String(artifact.id) !== artifactId ||
    artifact.name !== artifactName ||
    artifact.expired !== false ||
    artifact.digest !== 'sha256:' + archiveSha ||
    String(origin?.id) !== runId ||
    origin.head_sha !== ctx.base ||
    String(origin.repository_id) !== ctx.repositoryId ||
    String(origin.head_repository_id) !== ctx.repositoryId ||
    String(run.id) !== runId ||
    run.path !== workflow ||
    run.head_branch !== 'main' ||
    run.head_sha !== ctx.base ||
    repoId(run.repository) !== ctx.repositoryId ||
    repoId(run.head_repository) !== ctx.repositoryId ||
    !['push', 'workflow_dispatch'].includes(run.event) ||
    run.conclusion !== 'success' ||
    !number.test(String(run.run_attempt)) ||
    !ancestor(run.head_sha, ctx.base)
  ) {
    throw new Error('The plan artifact does not belong to the trusted main release workflow');
  }
  const named = json(url(ctx.repo, 'actions/runs/' + runId + '/artifacts?name=' + artifactName));
  if (
    named.total_count !== 1 ||
    named.artifacts.length !== 1 ||
    String(named.artifacts[0].id) !== artifactId
  ) {
    throw new Error('Could not uniquely attribute the artifact to the exact planning run');
  }
  const jobs = json(
    url(ctx.repo, 'actions/runs/' + runId + '/attempts/' + run.run_attempt + '/jobs?per_page=100'),
  );
  const producers = jobs.jobs.filter(
    (job) =>
      job.name === 'release-pr' &&
      job.conclusion === 'success' &&
      job.steps.some(
        (step) => step.name === 'Retain exact release intent' && step.conclusion === 'success',
      ),
  );
  if (producers.length !== 1) throw new Error('The exact planning job did not retain an intent');

  const archive = exec('gh', ['api', url(ctx.repo, 'actions/artifacts/' + artifactId + '/zip')]);
  if (digest(archive) !== archiveSha) throw new Error('Downloaded intent archive digest differs');
  mkdirSync(directory, { recursive: true });
  const archivePath = join(directory, 'artifact.zip');
  writeFileSync(archivePath, archive);
  const listed = exec('unzip', ['-Z1', archivePath]).toString().trim().split('\n').sort();
  if (listed.join('\n') !== names.join('\n'))
    throw new Error('Unrecognized release intent archive files');
  for (const name of names)
    writeFileSync(join(directory, name), exec('unzip', ['-p', archivePath, name]));
  const intentBytes = readFileSync(join(directory, 'intent.json'));
  if (digest(intentBytes) !== intentSha) throw new Error('The authorized intent bytes differ');
  const intent = JSON.parse(intentBytes.toString());
  if (
    String(intent.run) !== runId ||
    intent.attempt !== String(run.run_attempt) ||
    intent.repository !== ctx.repositoryId ||
    intent.workflowSha !== run.head_sha
  ) {
    throw new Error('The intent does not agree with its authenticated producing run');
  }
  return intent;
}

export function validVersion(value) {
  return typeof value === 'string' && version.test(value);
}
