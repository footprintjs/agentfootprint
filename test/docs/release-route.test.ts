import { it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

function runReleaseTests(files: string[]): void {
  try {
    execFileSync(
      process.execPath,
      ['--test', '--test-reporter=tap', '--test-concurrency=1', ...files],
      {
        cwd: fileURLToPath(new URL('../../', import.meta.url)),
        stdio: 'pipe',
        encoding: 'utf8',
        timeout: 60_000,
        maxBuffer: 1024 * 1024,
      },
    );
  } catch (error) {
    // A failing contract must expose its TAP, not an opaque Buffer summary.
    const child = error as { stdout?: string; stderr?: string };
    if (typeof child.stdout === 'string') process.stderr.write(child.stdout);
    if (typeof child.stderr === 'string') process.stderr.write(child.stderr);
    throw error;
  }
}

it('runs the producer, publisher and candidate package contracts', () => {
  runReleaseTests([
    'scripts/release-route.test.mjs',
    'scripts/publish-source.test.mjs',
    'scripts/publish-manifest.test.mjs',
    'scripts/publish-archive/archive.test.mjs',
    'scripts/publish-archive/route.test.mjs',
    'scripts/publish-archive/build.test.mjs',
    'scripts/publish-archive/profile.test.mjs',
    'scripts/publish-archive/lifecycle.test.mjs',
    'scripts/publish-archive/wrapper.test.mjs',
    'scripts/release-route-guards.test.mjs',
  ]);
}, 90_000);

it('runs the proposal writer against a disposable Git receiver', () => {
  runReleaseTests(['scripts/release-route-git.test.mjs']);
}, 90_000);

it('rehearses changelog-only proposal recovery without a live release write', () => {
  runReleaseTests(['scripts/release-route-notes-correction.test.mjs']);
}, 90_000);

it('rehearses generated proposal correction and exact approval offline', () => {
  runReleaseTests(['scripts/release-route-generated-correction.test.mjs']);
}, 90_000);
