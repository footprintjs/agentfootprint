/** File access for the local code session. The Node filesystem is resolved at use. */
import { CodeSandboxError } from '../../provider-contract/codeSandbox.js';
import type { CodeFile } from '../../provider-contract/types.js';
import { lazyRequire } from '../../lib/lazyRequire.js';

/** The slice of `node:fs` used for staging, reads and opt-in listing.
 * Ordinary sessions load it only when a file operation needs it. */
export interface FsModuleLike {
  readonly mkdtempSync?: (prefix: string) => string;
  readonly mkdirSync?: (path: string) => void;
  readonly lstatSync?: (
    path: string,
    options: { bigint: true },
  ) => { readonly dev: bigint; readonly ino: bigint; isDirectory(): boolean };

  readonly writeFileSync?: (path: string, data: string | Uint8Array) => void;
  readonly rmSync?: (path: string, options?: { recursive?: boolean; force?: boolean }) => void;
  readonly opendirSync?: (
    path: string,
    options: { encoding: 'buffer'; bufferSize: number },
  ) => {
    readSync(): { readonly name: string | Uint8Array; isFile(): boolean } | null;
    closeSync(): void;
  };
  readonly realpathSync?: (path: string) => string;
  readonly openSync?: (path: string, flags: string | number) => number;
  /** The open flags a read uses where the platform has them. */
  readonly constants?: {
    readonly O_RDONLY?: number;
    readonly O_NONBLOCK?: number;
    readonly O_NOFOLLOW?: number;
  };
  readonly fstatSync?: (fd: number) => { isFile(): boolean; readonly size: number };
  readonly readSync?: (
    fd: number,
    buffer: Uint8Array,
    offset: number,
    length: number,
    position: number | null,
  ) => number;
  readonly closeSync?: (fd: number) => void;
}

/** `node:fs`, or a refusal naming what `purpose` needs. Lazy for the same
 *  reason `node:child_process` is: a browser bundle that never stages or
 *  reads must not pay for a module it cannot have. */
export function resolveFs(
  options: { readonly _fs?: FsModuleLike },
  purpose: 'staging inputs' | 'reading files' | 'listing files',
): FsModuleLike {
  if (options._fs) return options._fs;
  try {
    return lazyRequire<FsModuleLike>('node:fs');
  } catch {
    if (purpose === 'listing files') {
      throw new Error('localCodeRunner: listing files needs node:fs.');
    }
    throw new Error(
      purpose === 'staging inputs'
        ? 'localCodeRunner: staging inputs needs `node:fs`, which this runtime does not provide ' +
          '(a browser bundle, or a restricted worker). Use a runner whose backend can write ' +
          'into its own session, or drop the tool’s `wants` declaration.'
        : 'localCodeRunner: reading files needs `node:fs`, which this runtime does not provide ' +
          '(a browser bundle, or a restricted worker); a runner whose backend reads its own ' +
          'session can.',
    );
  }
}

/** One private directory per session, under the OS temp root. */
export function makeStagingDir(fs: FsModuleLike, root: string | undefined): string {
  const mkdtempSync = fs.mkdtempSync;
  if (typeof mkdtempSync !== 'function') {
    throw new Error('localCodeRunner: `node:fs` resolved but `mkdtempSync` is missing.');
  }
  const base = root ?? lazyRequire<{ tmpdir(): string }>('node:os').tmpdir();
  return mkdtempSync(`${base}/af-code-`);
}

export function writeFile(fs: FsModuleLike, path: string, data: string | Uint8Array): void {
  const writeFileSync = fs.writeFileSync;
  if (typeof writeFileSync !== 'function') {
    throw new Error('localCodeRunner: `node:fs` resolved but `writeFileSync` is missing.');
  }
  writeFileSync(path, data);
}

/** How much of a file one `readSync` asks for. */
const READ_CHUNK_BYTES = 64 * 1024;

/**
 * Read ONE file under `root`, whole or not at all.
 *
 * `relative` has already passed the port's lexical rule; this adds the one
 * check only the caller's own machine can make — the file's REAL location,
 * after every symbolic link, must still be inside the real working directory.
 * (A sandbox has no such check to make: its whole disk is its own.) The check
 * and the open are two calls, not one atomic step; this is a development-loop
 * runner, and its module header says what it is not.
 *
 * Bounded twice: the size the file reports is checked before a byte is read,
 * and the read itself stops one chunk past `maxBytes` — a file that grew in
 * between is refused too, never handed back cut.
 */
export function readWithin(
  fs: FsModuleLike,
  root: string,
  relative: string,
  maxBytes: number,
): CodeFile {
  const realpath = fsMember(fs, 'realpathSync');
  const open = fsMember(fs, 'openSync');
  const fstat = fsMember(fs, 'fstatSync');
  const read = fsMember(fs, 'readSync');
  const close = fsMember(fs, 'closeSync');
  let real: string;
  let realRoot: string;
  try {
    realRoot = realpath(root);
    real = realpath(`${root}/${relative}`);
  } catch (err) {
    throw notReturned(relative, errnoOf(err));
  }
  if (!isBelow(realRoot, real)) {
    throw new CodeSandboxError(
      'path-refused',
      `localCodeRunner: '${relative}' leads outside the working directory through a link, ` +
        'so it is not read.',
      { path: relative },
    );
  }
  let fd: number;
  try {
    fd = open(real, readFlags(fs));
  } catch (err) {
    throw notReturned(relative, errnoOf(err));
  }
  try {
    const stat = fstat(fd);
    if (!stat.isFile()) throw notReturned(relative, 'not a regular file');
    if (stat.size > maxBytes) throw tooLarge(relative, stat.size, maxBytes);
    const chunks: Uint8Array[] = [];
    const chunk = new Uint8Array(Math.min(READ_CHUNK_BYTES, maxBytes + 1));
    let total = 0;
    for (;;) {
      const n = read(fd, chunk, 0, chunk.length, null);
      if (n === 0) break;
      total += n;
      if (total > maxBytes) throw tooLarge(relative, total, maxBytes);
      chunks.push(chunk.slice(0, n));
    }
    const data = new Uint8Array(total);
    let at = 0;
    for (const part of chunks) {
      data.set(part, at);
      at += part.byteLength;
    }
    return { path: relative, data, bytes: total };
  } finally {
    close(fd);
  }
}

/**
 * How a read opens its file: read-only, and — where the platform has the flags
 * — NON-BLOCKING, so a named pipe the session's code made cannot freeze this
 * process waiting for a writer (the `isFile` check after the open refuses it),
 * and NO-FOLLOW, so a link swapped in after the real-path check is not
 * followed. Plain `'r'` where the platform has neither.
 */
function readFlags(fs: FsModuleLike): string | number {
  const c = fs.constants;
  if (c?.O_NONBLOCK === undefined) return 'r';
  return (c.O_RDONLY ?? 0) | c.O_NONBLOCK | (c.O_NOFOLLOW ?? 0);
}

/** A canonical local directory ending in its native separator. */
export function directoryPrefix(root: string): string {
  const separator = root.includes('\\') && !root.includes('/') ? '\\' : '/';
  return root.endsWith(separator) ? root : `${root}${separator}`;
}

/**
 * Is `candidate` strictly below `root`? Both are real paths from the same
 * `realpathSync`, so they share one spelling of the root and one separator
 * style. String work rather than `node:path`, so reading files adds no Node
 * module to the browser-safe door's call-time graph.
 */
export function isBelow(root: string, candidate: string): boolean {
  const base = directoryPrefix(root);
  return candidate.startsWith(base) && candidate.length > base.length;
}

export function fsMember<K extends keyof FsModuleLike>(
  fs: FsModuleLike,
  name: K,
): NonNullable<FsModuleLike[K]> {
  const member = fs[name];
  if (typeof member !== 'function') {
    throw new Error(`localCodeRunner: \`node:fs\` resolved but \`${name}\` is missing.`);
  }
  return member as NonNullable<FsModuleLike[K]>;
}

function errnoOf(err: unknown): string {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : 'unreadable';
}

function notReturned(relative: string, why: string): CodeSandboxError {
  return new CodeSandboxError(
    'file-not-returned',
    `localCodeRunner: no file could be read at '${relative}' (${why}).`,
    { path: relative },
  );
}

function tooLarge(relative: string, bytes: number, maxBytes: number): CodeSandboxError {
  return new CodeSandboxError(
    'file-too-large',
    `localCodeRunner: '${relative}' is at least ${bytes} bytes and this read allows ` +
      `${maxBytes}. Nothing was returned — a file is never handed back cut. Raise \`maxBytes\`, ` +
      'or have the code write something smaller.',
    { path: relative, bytes, limit: maxBytes },
  );
}
