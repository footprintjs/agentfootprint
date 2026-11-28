/**
 * Run a TypeScript fixture as a REAL second process.
 *
 * Some claims cannot be tested inside one process, and "a conversation
 * survives the process that had it" is the clearest of them: every convincing
 * in-process substitute still shares a heap with the thing it is meant to have
 * lost. So the fixture is bundled with esbuild (already a devDependency — no
 * network, no extra loader) and handed to `node`.
 *
 * The bundle is written INSIDE the repo's `node_modules` so that Node resolves
 * the packages the library imports (`footprintjs`) exactly the way it would in
 * a consumer's install — from the same `node_modules` this repo already has.
 * Only the library's own source is bundled; everything else stays external.
 */

import { execFile, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const invokeChild = promisify(execFile);

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
/** Inside node_modules so package resolution works, and ignored by every tool. */
const BUILD_DIR = join(REPO_ROOT, 'node_modules', '.agentfootprint-child');

export interface ChildResult {
  readonly stdout: string;
  readonly stderr: string;
}

/**
 * Bundle `entry` (a .ts path) and run it in a fresh `node` process.
 *
 * @param options.timeoutMs - Kill the child after this long. For a fixture that
 *   proves something does NOT spin: a spin in-process would starve the test's
 *   own timer, so only a separate process can be stopped and named.
 * @throws whatever `node` wrote to stderr, when the child exits non-zero or
 *   is killed at `timeoutMs` — a child that failed silently would show up as
 *   an unhelpful parse error in the assertion below it.
 */
export async function runInChildProcess(
  entry: string,
  env: Record<string, string>,
  options: { readonly timeoutMs?: number } = {},
): Promise<ChildResult> {
  const fixture = await prepareChildProcess(entry);
  try {
    return fixture.run(env, options);
  } finally {
    fixture.dispose();
  }
}

/** Prepare one bundle for a fixture that must start several independent Node processes. */
export async function prepareChildProcess(entry: string) {
  const esbuild = (await import('esbuild')) as typeof import('esbuild');
  mkdirSync(BUILD_DIR, { recursive: true });
  const outfile = join(BUILD_DIR, `child-${process.pid}-${randomUUID()}.mjs`);
  const dispose = () => rmSync(outfile, { force: true });

  try {
    await esbuild.build({
      entryPoints: [entry],
      outfile,
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node20',
      // Everything in node_modules stays external and resolves at run time.
      packages: 'external',
      // The library loads a few optional modules through `lazyRequire`, which is
      // a real `require` at run time. An ESM bundle has none, and esbuild's shim
      // throws rather than guess — so give the bundle the same `createRequire`
      // the package's own ESM build gets from `scripts/postbuild-esm.mjs`. The
      // banner lands above esbuild's shim, which then finds a real `require` and
      // uses it. Without this the child cannot open `node:sqlite`, which is the
      // one thing it exists to do.
      banner: {
        js: [
          "import { createRequire as __createRequire } from 'node:module';",
          'const require = __createRequire(import.meta.url);',
        ].join('\n'),
      },
      logLevel: 'silent',
    });
  } catch (error) {
    dispose();
    throw error;
  }

  return {
    dispose,
    runAsync(
      env: Record<string, string>,
      options: { readonly timeoutMs?: number } = {},
    ): Promise<ChildResult> {
      return invokeChild(process.execPath, [outfile], {
        env: { ...process.env, ...env },
        encoding: 'utf8',
        ...(options.timeoutMs !== undefined && { timeout: options.timeoutMs }),
      });
    },
    run(env: Record<string, string>, options: { readonly timeoutMs?: number } = {}): ChildResult {
      try {
        const stdout = execFileSync(process.execPath, [outfile], {
          env: { ...process.env, ...env },
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
          ...(options.timeoutMs !== undefined && { timeout: options.timeoutMs }),
        });
        return { stdout, stderr: '' };
      } catch (err) {
        const e = err as { stderr?: Buffer | string; stdout?: Buffer | string };
        throw new Error(
          `child process failed.\n--- stderr ---\n${String(e.stderr ?? '')}\n` +
            `--- stdout ---\n${String(e.stdout ?? '')}`,
        );
      }
    },
  };
}
