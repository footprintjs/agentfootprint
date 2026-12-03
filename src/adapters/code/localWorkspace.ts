/** Custody of an opted-in local code workspace. Ordinary sessions do not open one. */
import { lazyRequire } from '../../lib/lazyRequire.js';
import { CodeSandboxError } from '../../provider-contract/codeSandbox.js';
import { fsMember, makeStagingDir, type FsModuleLike } from './localFiles.js';

export interface LocalWorkspace {
  workingDirectory(): string;
  stagingDirectory(): string;
  dispose(): void;
}

function unavailable(): CodeSandboxError {
  return new CodeSandboxError(
    'path-refused',
    'code session: its original workspace is unavailable.',
  );
}

function ownDirectory(fs: FsModuleLike, path: string): () => void {
  const stat = fsMember(fs, 'lstatSync');
  const realpath = fsMember(fs, 'realpathSync');
  const first = stat(path, { bigint: true });
  if (!first.isDirectory() || realpath(path) !== path) throw unavailable();
  return () => {
    try {
      const current = stat(path, { bigint: true });
      if (
        current.isDirectory() &&
        current.dev === first.dev &&
        current.ino === first.ino &&
        realpath(path) === path
      )
        return;
    } catch {
      // A missing or unresolvable workspace proves no authority.
    }
    throw unavailable();
  };
}

export function openLocalWorkspace(fs: FsModuleLike, parent: string | undefined): LocalWorkspace {
  const realpath = fsMember(fs, 'realpathSync');
  const mkdir = fsMember(fs, 'mkdirSync');
  const remove = fsMember(fs, 'rmSync');
  const base = parent ?? lazyRequire<{ tmpdir(): string }>('node:os').tmpdir();
  const join = lazyRequire<{ join(...paths: string[]): string }>('node:path').join;
  const root = realpath(makeStagingDir(fs, realpath(base)));
  const checkRoot = ownDirectory(fs, root);
  const inputs = join(root, 'af-inputs');
  let checkInputs: () => void;
  try {
    mkdir(inputs);
    checkInputs = ownDirectory(fs, inputs);
  } catch (error) {
    checkRoot();
    remove(root, { recursive: true, force: true });
    throw error;
  }
  const check = () => {
    checkRoot();
    checkInputs();
  };
  return {
    workingDirectory() {
      check();
      return root;
    },
    stagingDirectory() {
      check();
      return inputs;
    },
    dispose() {
      check();
      remove(root, { recursive: true, force: true });
    },
  };
}
