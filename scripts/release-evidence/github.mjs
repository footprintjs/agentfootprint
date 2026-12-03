import { execFileSync } from 'node:child_process';

export const oid = (value) => typeof value === 'string' && /^[0-9a-f]{40}$/.test(value);
export const positiveId = (value) => Number.isSafeInteger(value) && value > 0;

export function github(repo) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('Invalid repository identity');
  const endpoint = (resource) => 'repos/' + repo + '/' + resource;
  const request = (args, limit = 4 * 1024 * 1024) =>
    execFileSync('gh', ['api', '--hostname', 'github.com', ...args], {
      timeout: 30_000,
      maxBuffer: limit,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  const json = (resource) => JSON.parse(request([endpoint(resource)]).toString());
  return {
    json,
    jobLogs(id, limit) {
      // The runner surrounds echoed commands with ANSI escapes. Capture the
      // bounded response for marker matching. Never render the raw log.
      return request(['--allow-escape-sequences', endpoint('actions/jobs/' + id + '/logs')], limit);
    },
    artifact(id, limit) {
      return request([endpoint('actions/artifacts/' + id + '/zip')], limit);
    },
  };
}
