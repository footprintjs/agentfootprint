import { appendFileSync, copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  captureCandidate,
  git,
  importCandidate,
  isOid,
  parents,
  preparedCommit,
  proposeGraph,
  pushExact,
  remoteRefs,
  tree,
  verifyGraph,
  reusableHead,
  zero,
} from './git.mjs';
import {
  artifactName,
  createProposal,
  digest,
  landedSquash,
  openProposal,
  readAuthorizedArtifact,
  releaseApp,
  reviewStamp,
  validVersion,
} from './github.mjs';
import { checkPreparedHeading, proposalHeadingSource } from './heading-date.mjs';
import { planNotesCorrection, verifyNotesCorrection } from './notes-correction.mjs';
import { releaseReadback } from './replacement-readback.mjs';

const env = process.env;
const ctx = {
  base: env.BASE,
  repo: env.GITHUB_REPOSITORY,
  repositoryId: env.GITHUB_REPOSITORY_ID,
  event: env.GITHUB_EVENT_NAME,
  actorId: env.GITHUB_ACTOR_ID,
  ref: env.GITHUB_REF,
  workflowSha: env.GITHUB_WORKFLOW_SHA,
  attempt: env.GITHUB_RUN_ATTEMPT,
};
const work = join(env.RUNNER_TEMP, 'release-writer');
const source = join(env.RUNNER_TEMP, 'release-pr');
const intentPath = join(work, 'intent.json');
const bundlePath = join(work, 'proposal.bundle');
const notesPath = join(work, 'notes.md');
const selector = env.APPROVED_PROPOSAL ?? '';
const stable = /^[0-9a-f]{64}$/;

function writeOutput(key, value) {
  appendFileSync(env.GITHUB_OUTPUT, key + '=' + value + '\n');
}
function checkedRefs(plan) {
  const refs = remoteRefs();
  if (refs.main !== ctx.base || (plan && refs.old !== plan.old)) {
    throw new Error('Main or the expected proposal ref moved');
  }
  return refs.old;
}
function checkedPlan(plan) {
  if (
    plan.repository !== ctx.repositoryId ||
    plan.base !== ctx.base ||
    plan.workflowSha !== ctx.base ||
    ![plan.base, plan.old, plan.head, plan.prepared, plan.target].every(isOid) ||
    !Array.isArray(plan.orderedParents) ||
    !plan.orderedParents.every(isOid) ||
    !(plan.landing === null || isOid(plan.landing)) ||
    !(plan.number === null
      ? plan.review === null
      : Number.isSafeInteger(plan.number) && stable.test(plan.review)) ||
    !validVersion(plan.version) ||
    !stable.test(plan.bundleDigest) ||
    !stable.test(plan.notesDigest)
  ) {
    throw new Error('Invalid proposal intent coordinates');
  }
  if (
    digest(readFileSync(bundlePath)) !== plan.bundleDigest ||
    digest(readFileSync(notesPath)) !== plan.notesDigest
  ) {
    throw new Error('Bundle or release notes differ from the exact intent');
  }
  importCandidate(bundlePath, plan);
  verifyNotesCorrection(plan, readFileSync(notesPath, 'utf8'));
  verifyGraph(plan);
  assertVersion(plan);
  return plan;
}
function assertVersion(plan) {
  if (JSON.parse(git('show', plan.head + ':package.json')).version !== plan.version) {
    throw new Error('Proposed package version does not match the intent');
  }
}

function preflight(plan) {
  const old = checkedRefs(plan);
  const current = openProposal(ctx, old);
  if (plan.number !== null) {
    if (!selector || current?.number !== plan.number || reviewStamp(ctx, current) !== plan.review) {
      throw new Error('The open proposal or its exact approval snapshot changed');
    }
  } else if (current || landedSquash(ctx, ctx.base, old) !== plan.landing) {
    throw new Error('The expected prior proposal state changed');
  }
}

function chooseHeading() {
  const old = checkedRefs();
  const prior = openProposal(ctx, old);
  if (prior) {
    // The preparation checkout is shallow. Fetch the verified object without
    // switching branches or consulting an unchecked successor of release/next.
    git('fetch', '--no-tags', '--depth=1', '--no-write-fetch-head', 'origin', old);
  }
  const source = proposalHeadingSource(prior, process.argv[3]);
  writeOutput('source', JSON.stringify(source));
  if (source) {
    writeOutput('date', source.date);
    console.log(
      'Retaining release heading ' +
        source.date +
        ' from App PR #' +
        source.number +
        ' at ' +
        source.head,
    );
  }
}
function planFromPreparation() {
  const old = checkedRefs();
  const prior = openProposal(ctx, old);
  const prepared = preparedCommit(join(source, 'release.bundle'), ctx.base);
  checkPreparedHeading(prior, env.VERSION, prepared, env.HEADING_SOURCE);
  const target = tree(prepared);
  if (prior && reusableHead(ctx.base, old, target)) {
    console.log('The exact App proposal is already current; reconciling read-only.');
    return;
  }
  const landing = prior ? null : landedSquash(ctx, ctx.base, old);
  const coordinates = { base: ctx.base, old, prepared, version: env.VERSION };
  const notes = readFileSync(join(source, 'notes.md'), 'utf8');
  const correction = prior ? planNotesCorrection(coordinates, notes) : null;
  const head = proposeGraph(ctx.base, prepared, old, landing, correction);
  const plan = {
    repository: ctx.repositoryId,
    workflowSha: ctx.workflowSha,
    run: env.GITHUB_RUN_ID,
    attempt: ctx.attempt,
    base: ctx.base,
    old,
    head,
    prepared,
    target,
    orderedParents: parents(head),
    landing,
    number: prior?.number ?? null,
    review: prior ? reviewStamp(ctx, prior) : null,
    version: env.VERSION,
    ...(correction === null ? {} : { correction }),
  };
  if (!validVersion(plan.version)) throw new Error('Invalid prepared stable version');
  assertVersion(plan);
  verifyGraph(plan);
  mkdirSync(work, { recursive: true });
  captureCandidate(bundlePath, plan);
  copyFileSync(join(source, 'notes.md'), notesPath);
  plan.bundleDigest = digest(readFileSync(bundlePath));
  plan.notesDigest = digest(readFileSync(notesPath));
  const bytes = JSON.stringify(plan) + '\n';
  writeFileSync(intentPath, bytes);
  writeOutput('intent', digest(bytes));
  if (prior) {
    // No writer token is minted for an automatic open-proposal refresh.
    writeOutput('retain', 'true');
  } else {
    writeOutput('apply', 'true');
  }
}

function planAuthorized() {
  const plan = checkedPlan(readAuthorizedArtifact(ctx, selector, work));
  if (plan.number === null || plan.landing !== null) {
    throw new Error('The dispatch authorizes only an exact open-proposal replacement');
  }
  preflight(plan);
  writeOutput('intent', digest(readFileSync(intentPath)));
  writeOutput('apply', 'true');
}

function apply() {
  const bytes = readFileSync(intentPath);
  if (
    !env.PROPOSAL_APP_TOKEN ||
    env.APP_SLUG + '[bot]' !== releaseApp.login ||
    env.VALIDATED_INTENT !== digest(bytes)
  ) {
    throw new Error('Release App or verified intent changed before the write');
  }
  const plan = checkedPlan(JSON.parse(bytes.toString()));
  preflight(plan);
  try {
    pushExact(plan);
  } catch (error) {
    if (plan.correction != null) releaseReadback(ctx, plan, false);
    throw error;
  }
  console.log('Acknowledged release ref advance ' + plan.old + ' → ' + plan.head);
  if (plan.correction != null) {
    releaseReadback(ctx, plan, true);
    return;
  }
  const refs = remoteRefs();
  if (refs.main !== ctx.base || refs.old !== plan.head) {
    throw new Error(
      'Main or the release head moved after push; leave the exact write for reconciliation',
    );
  }
  const open = openProposal(ctx, plan.head);
  if (open) {
    if (plan.number !== null && open.number !== plan.number)
      throw new Error('Proposal identity changed after push');
    console.log('Verified exact App PR #' + open.number + ' without a metadata write');
    return;
  }
  if (plan.number !== null)
    throw new Error('Updated PR is not visible; leave the branch for reconciliation');
  const body =
    readFileSync(notesPath, 'utf8') +
    '\n---\nWritten by the Release workflow from the change fragments on main. Merge only after an exact-head verdict and all required checks.';
  const pr = createProposal(ctx, plan, body);
  console.log('Created exact App PR #' + pr + ' at ' + plan.head);
}

function describe() {
  const id = env.ARTIFACT_ID;
  const archive = env.ARCHIVE_SHA;
  const intent = env.INTENT_SHA;
  if (!/^[1-9][0-9]*$/.test(id) || !stable.test(archive) || !stable.test(intent)) {
    throw new Error('Actions did not return the retained plan identity');
  }
  const plan = JSON.parse(readFileSync(intentPath, 'utf8'));
  appendFileSync(
    env.GITHUB_STEP_SUMMARY,
    'Open proposal #' +
      plan.number +
      ' was left at ' +
      plan.old +
      '. The exact proposed head is ' +
      plan.head +
      '.\n\n' +
      'After reviewing the transition, the release operator can dispatch on main with approved_proposal:\n\n' +
      env.GITHUB_RUN_ID +
      ':' +
      id +
      ':' +
      archive +
      ':' +
      intent +
      '\n',
  );
}

try {
  if (
    !ctx.repo ||
    !/^[1-9][0-9]*$/.test(ctx.repositoryId) ||
    !isOid(ctx.base) ||
    ctx.workflowSha !== ctx.base ||
    git('rev-parse', 'HEAD') !== ctx.base
  ) {
    throw new Error(
      'The writer must run the current pinned main workflow from that same trusted checkout',
    );
  }
  switch (process.argv[2]) {
    case 'heading':
      chooseHeading();
      break;
    case 'plan':
      if (selector) planAuthorized();
      else planFromPreparation();
      break;
    case 'apply':
      apply();
      break;
    case 'describe':
      describe();
      break;
    default:
      throw new Error('Unknown writer phase for ' + artifactName);
  }
} catch (error) {
  console.error('Release writer: ' + error.message);
  process.exitCode = 1;
}
