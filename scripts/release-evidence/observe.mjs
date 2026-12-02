import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { github, oid, positiveId } from './github.mjs';
import { readUploadReceipt, requireProof, uploadIdentity } from './upload.mjs';

export function observeTestedTree(
  { repo, repositoryId, runId, attempt, pr, base, head, checkout, tree },
  api,
) {
  requireProof(
    /^\w[\w.-]*\/\w[\w.-]*$/.test(repo) &&
      /^[1-9]\d*$/.test(repositoryId) &&
      [runId, attempt, pr].every(positiveId) &&
      [base, head, checkout, tree].every(oid),
    'invalid CI observation coordinates',
  );
  const run = api.json('actions/runs/' + runId);
  const workflow = api.json('actions/workflows/ci.yml');
  requireProof(
    run.id === runId &&
      run.run_attempt === attempt &&
      run.event === 'pull_request' &&
      run.head_sha === head &&
      positiveId(workflow.id) &&
      run.workflow_id === workflow.id &&
      run.path === '.github/workflows/ci.yml' &&
      workflow.path === run.path &&
      [run.repository, run.head_repository].every(
        (item) => item?.full_name === repo && String(item.id) === repositoryId,
      ),
    'CI workflow run does not match this pull request attempt',
  );
  const jobs = api.json('actions/runs/' + runId + '/attempts/' + attempt + '/jobs?per_page=100');
  const producers = jobs.jobs?.filter((job) => job.name === 'tested-tree');
  requireProof(
    jobs.total_count === jobs.jobs?.length &&
      producers?.length === 1 &&
      producers[0].conclusion === 'success',
    'this attempt does not have one successful receipt producer',
  );
  const producer = producers[0];
  const upload = uploadIdentity(api, run, producer);
  const receipt = readUploadReceipt(api, run, repositoryId, upload);
  const expected = {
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
  requireProof(
    receipt &&
      Object.keys(receipt).length === Object.keys(expected).length &&
      Object.entries(expected).every(
        ([key, value]) => Object.hasOwn(receipt, key) && receipt[key] === value,
      ),
    'receipt does not match the exact pull request merge checkout',
  );
  const commit = api.json('git/commits/' + checkout);
  requireProof(
    commit.sha === checkout &&
      commit.tree?.sha === tree &&
      commit.parents?.length === 2 &&
      commit.parents[0]?.sha === base &&
      commit.parents[1]?.sha === head,
    'GitHub merge checkout does not have the recorded ordered parents and tree',
  );
  return {
    runId,
    attempt,
    pr,
    producerJob: producer.id,
    artifactId: upload.id,
    archiveSha256: upload.digest,
    checkout,
    parents: [base, head],
    tree,
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const env = process.env;
  let summary;
  try {
    const report = observeTestedTree(
      {
        repo: env.GITHUB_REPOSITORY,
        repositoryId: env.GITHUB_REPOSITORY_ID,
        runId: Number(env.GITHUB_RUN_ID),
        attempt: Number(env.GITHUB_RUN_ATTEMPT),
        pr: Number(env.PR),
        base: env.BASE_SHA,
        head: env.HEAD_SHA,
        checkout: env.GITHUB_SHA,
        tree: env.CHECKED_TREE,
      },
      github(env.GITHUB_REPOSITORY),
    );
    const received = JSON.stringify(report, null, 2);
    console.log('Verified CI receipt\n' + received);
    summary = '## CI receipt observation\n\n```json\n' + received + '\n```\n';
  } catch (error) {
    console.error('CI receipt observation unavailable. ' + error.message.replace(/[\r\n]/g, ' '));
    summary = '## CI receipt observation unavailable\n';
    process.exitCode = 1;
  }
  appendFileSync(env.GITHUB_STEP_SUMMARY, summary);
}
