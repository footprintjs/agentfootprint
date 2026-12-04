import { throwIfAborted } from '../../lib/abort.js';
import {
  codeFileListLimit,
  codeFileNameBytes,
  MAX_CODE_FILE_LIST_BYTES,
} from '../../provider-contract/types/code.js';
import { CodeSandboxError, sandboxPath } from '../../provider-contract/codeSandbox.js';
import type { CodeFileListing, CodeListFilesOptions } from '../../provider-contract/types.js';
import { fsMember, isBelow, type FsModuleLike } from './localFiles.js';

const MAX_DIRECTORY_LENGTH = 4096;

function openDirectory(fs: FsModuleLike, root: string, relative: string | undefined) {
  const realpath = fsMember(fs, 'realpathSync');
  const opendir = fsMember(fs, 'opendirSync');
  try {
    const real = relative === undefined ? root : realpath(root + '/' + relative);
    if (relative !== undefined && !isBelow(root, real)) {
      throw new CodeSandboxError(
        'path-refused',
        'code session: directory leads outside its workspace.',
      );
    }
    return opendir(real, { encoding: 'buffer', bufferSize: 1 });
  } catch (error) {
    if (error instanceof CodeSandboxError) throw error;
    throw new Error('code session: directory could not be listed.');
  }
}

/** Read names only. Do not traverse directories or follow symlink entries. */
export function listLocalCodeFiles(
  fs: FsModuleLike,
  workingDirectory: () => string,
  options: CodeListFilesOptions,
): CodeFileListing {
  const maxEntries = codeFileListLimit(options?.maxEntries);
  throwIfAborted(options.signal);
  const path = options.directory;
  if (path !== undefined && (typeof path !== 'string' || path.length > MAX_DIRECTORY_LENGTH)) {
    throw new TypeError(
      'code session: listFiles needs a directory path of at most 4096 characters.',
    );
  }
  const relative = path === undefined || path === '.' ? undefined : sandboxPath(path);
  const dir = openDirectory(fs, workingDirectory(), relative);
  const decode = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  const files: string[] = [];
  let bytes = 2;
  let omitted = false;
  try {
    for (let inspected = 0; inspected <= maxEntries; inspected++) {
      throwIfAborted(options.signal);
      const entry = dir.readSync();
      if (entry === null) return { files, truncated: omitted };
      if (inspected === maxEntries) break;
      if (!entry.isFile()) continue;
      if (entry.name.length > MAX_CODE_FILE_LIST_BYTES) break;
      let name: string;
      try {
        name = typeof entry.name === 'string' ? entry.name : decode.decode(entry.name);
        sandboxPath(relative === undefined ? name : relative + '/' + name);
      } catch {
        omitted = true;
        continue;
      }
      const rowBytes = codeFileNameBytes(name, MAX_CODE_FILE_LIST_BYTES - bytes, files.length > 0);
      if (rowBytes === undefined) break;
      bytes += rowBytes;
      files.push(name);
    }
    return { files, truncated: true };
  } finally {
    dir.closeSync();
  }
}
