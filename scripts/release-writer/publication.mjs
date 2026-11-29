import { execFileSync } from 'node:child_process';

const registry = 'https://registry.npmjs.org';
const packageName = 'agentfootprint';
const workflow = '.github/workflows/publish.yml';
const npmPublish = 'https://github.com/npm/attestation/tree/main/specs/publish/v0.1';
const slsa = 'https://slsa.dev/provenance/v1';

function publicJson(path) {
  const { PROPOSAL_APP_TOKEN: _appToken, GH_TOKEN: _readToken, ...environment } = process.env;
  try {
    const bytes = execFileSync(
      'curl',
      ['--fail', '--silent', '--show-error', '--max-time', '12', registry + path],
      {
        timeout: 15_000,
        env: environment,
        maxBuffer: 1024 * 1024,
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    return JSON.parse(bytes.toString());
  } catch {
    throw new Error('The exact predecessor npm evidence is unavailable');
  }
}

function statement(rows, predicate, name, checksum) {
  const matches = rows.filter((entry) => entry?.predicateType === predicate);
  if (
    matches.length !== 1 ||
    matches[0].bundle?.dsseEnvelope?.payloadType !== 'application/vnd.in-toto+json'
  ) {
    throw new Error('The predecessor does not have one matching npm attestation');
  }
  const data = JSON.parse(Buffer.from(matches[0].bundle.dsseEnvelope.payload, 'base64').toString());
  if (
    data.predicateType !== predicate ||
    data.subject?.length !== 1 ||
    data.subject[0].name !== name ||
    data.subject[0].digest?.sha512 !== checksum
  ) {
    throw new Error('The predecessor npm attestation does not match the exact archive');
  }
  return data.predicate;
}

export function verifyPublication(ctx, version, landing, github) {
  const release = github('releases/tags/v' + version);
  if (
    release.tag_name !== 'v' + version ||
    release.draft !== false ||
    release.prerelease !== false ||
    !Number.isFinite(Date.parse(release.published_at))
  ) {
    throw new Error('The predecessor has no exact official stable GitHub release');
  }

  const exact = publicJson('/' + packageName + '/' + version);
  const attestationPath = '/-/npm/v1/attestations/' + packageName + '@' + version;
  const integrity = /^sha512-([A-Za-z0-9+/]{86}==)$/.exec(exact.dist?.integrity ?? '')?.[1];
  if (
    exact.name !== packageName ||
    exact.version !== version ||
    !integrity ||
    exact.dist.tarball !==
      registry + '/' + packageName + '/-/' + packageName + '-' + version + '.tgz' ||
    exact.dist.attestations?.url !== registry + attestationPath
  ) {
    throw new Error('The exact predecessor package identity or integrity differs');
  }
  const checksum = Buffer.from(integrity, 'base64').toString('hex');
  const rows = publicJson(attestationPath).attestations;
  if (!Array.isArray(rows))
    throw new Error('The exact predecessor npm attestations are unavailable');
  const subject = 'pkg:npm/' + packageName + '@' + version;
  const published = statement(rows, npmPublish, subject, checksum);
  if (
    published?.registry !== registry ||
    published.name !== packageName ||
    published.version !== version
  ) {
    throw new Error('The registry attestation does not name the predecessor version');
  }

  const provenance = statement(rows, slsa, subject, checksum);
  const source = provenance?.buildDefinition;
  const workflowInfo = source?.externalParameters?.workflow;
  const gitHubParameters = source?.internalParameters?.github;
  const repoUrl = 'https://github.com/' + ctx.repo;
  const sourceRef =
    gitHubParameters?.event_name === 'release' ? 'refs/tags/v' + version : 'refs/heads/main';
  if (
    !['push', 'workflow_dispatch', 'release'].includes(gitHubParameters?.event_name) ||
    gitHubParameters.repository_id !== ctx.repositoryId ||
    workflowInfo?.repository !== repoUrl ||
    workflowInfo.path !== workflow ||
    workflowInfo.ref !== sourceRef ||
    !source.resolvedDependencies?.some(
      (dependency) =>
        dependency.uri === 'git+' + repoUrl + '@' + sourceRef &&
        dependency.digest?.gitCommit === landing,
    )
  ) {
    throw new Error('The npm provenance does not bind the official workflow to the landed source');
  }
  const prefix = repoUrl + '/actions/runs/';
  const invocation = provenance.runDetails?.metadata?.invocationId;
  const attempt =
    typeof invocation === 'string' && invocation.startsWith(prefix)
      ? /^([1-9][0-9]*)\/attempts\/([1-9][0-9]*)$/.exec(invocation.slice(prefix.length))
      : null;
  if (!attempt) throw new Error('The npm provenance names no exact official publisher attempt');
  const endpoint = 'actions/runs/' + attempt[1] + '/attempts/' + attempt[2];
  const run = github(endpoint);
  if (
    String(run.id) !== attempt[1] ||
    String(run.run_attempt) !== attempt[2] ||
    run.head_sha !== landing ||
    run.path !== workflow ||
    run.event !== gitHubParameters.event_name ||
    String(run.repository?.id) !== ctx.repositoryId ||
    String(run.head_repository?.id) !== ctx.repositoryId
  ) {
    throw new Error('The official publisher attempt does not match the predecessor');
  }
  const jobs = github(endpoint + '/jobs?per_page=100').jobs;
  const publishers = jobs.filter((job) => job.name === 'publish');
  if (
    publishers.length !== 1 ||
    publishers[0].conclusion !== 'success' ||
    !publishers[0].steps.some(
      (step) => step.name === 'Publish to npm' && step.conclusion === 'success',
    )
  ) {
    throw new Error('The exact official publisher did not complete');
  }
}
