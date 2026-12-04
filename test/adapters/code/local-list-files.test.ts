import {
  lstatSync,
  mkdtempSync,
  opendirSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { listCodeFiles } from '../../../src/index.js';
import { agentCoreCodeRunner } from '../../../src/adapters/code/agentcore.js';
import { localCodeRunner } from '../../../src/adapters/code/local.js';

let parent: string;
beforeEach(() => {
  parent = mkdtempSync(join(tmpdir(), 'af-file-list-test-'));
});
afterEach(() => {
  rmSync(parent, { recursive: true, force: true });
});

it('lists staged and produced files in the opted-in session and omits host and sibling files', async () => {
  writeFileSync(join(parent, 'host.txt'), 'host');
  const runner = localCodeRunner({ cwd: parent, listFiles: true });
  const session = await runner.start({ key: 'first' });
  const sibling = await runner.start({ key: 'second' });
  try {
    expect(await listCodeFiles(session, { maxEntries: 2 })).toEqual({
      status: 'listed',
      files: [],
      truncated: false,
    });
    const [staged] = await session.stageInputs!([{ name: 'dataset', data: 'test data' }]);
    const written = await session.execute({
      code: "const fs = require('node:fs'); const inputs = JSON.parse(process.env.AF_STAGED_INPUTS); fs.writeFileSync('report.txt', fs.readFileSync(inputs.dataset));",
    });
    expect(written.ok).toBe(true);
    expect(await listCodeFiles(session, { maxEntries: 2 })).toEqual({
      status: 'listed',
      files: ['report.txt'],
      truncated: false,
    });
    expect(await session.listFiles!({ directory: 'af-inputs', maxEntries: 1 })).toEqual({
      files: [basename(staged!.path)],
      truncated: false,
    });
    expect(await session.listFiles!({ maxEntries: 1 })).toMatchObject({ truncated: true });
    expect(await listCodeFiles(sibling, { maxEntries: 2 })).toEqual({
      status: 'listed',
      files: [],
      truncated: false,
    });
    const file = await session.readFile!('report.txt', { maxBytes: 16 });
    expect(new TextDecoder().decode(file.data as Uint8Array)).toBe('test data');
  } finally {
    await session.stop();
    await sibling.stop();
  }
  await expect(listCodeFiles(session, { maxEntries: 2 })).rejects.toThrow(/stopped/);
  const directory = opendirSync(parent);
  try {
    expect(directory.readSync()?.name).toBe('host.txt');
    expect(directory.readSync()).toBeNull();
  } finally {
    directory.closeSync();
  }
});

it('leaves the default local directory and unsupported provider behavior intact', async () => {
  const local = await localCodeRunner({ cwd: parent }).start({ key: 'ordinary' });
  const start = vi.fn(async () => ({ sessionId: 'mock-session' }));
  const invokeCodeInterpreter = vi.fn();
  const remote = await agentCoreCodeRunner({
    identifier: 'mock-interpreter',
    _client: { startSession: start, invoke: invokeCodeInterpreter, stopSession: vi.fn() },
  }).start({ key: 'remote' });
  try {
    expect(local.listFiles).toBeUndefined();
    expect(remote.listFiles).toBeUndefined();
    expect(await listCodeFiles(local, { maxEntries: 2 })).toEqual({ status: 'unsupported' });
    expect(await listCodeFiles(remote, { maxEntries: 2 })).toEqual({ status: 'unsupported' });
    expect(invokeCodeInterpreter).not.toHaveBeenCalled();
    await local.execute({ code: "require('node:fs').writeFileSync('ordinary.txt', 'ordinary')" });
    expect(await local.readFile!('ordinary.txt', { maxBytes: 16 })).toMatchObject({ bytes: 8 });
  } finally {
    await local.stop();
    await remote.stop();
  }
});

it('rejects escapes and bounds before opening a directory, skips links and supports nested reads', async () => {
  const open = vi.fn(opendirSync);
  const stat = vi.fn((path: string, options: { bigint: true }) => lstatSync(path, options));
  const session = await localCodeRunner({
    cwd: parent,
    listFiles: true,
    _fs: {
      ...(await import('node:fs')),
      opendirSync: open,
      lstatSync: stat,
    },
  }).start({ key: 'bounds' });
  try {
    const [staged] = await session.stageInputs!([{ name: 'fixture', data: '' }]);
    symlinkSync(parent, join(dirname(dirname(staged!.path)), 'outward'), 'dir');
    await session.execute({
      code: "const fs = require('node:fs'); fs.mkdirSync('nested'); fs.writeFileSync('nested/ok', 'yes');",
    });
    stat.mockClear();
    for (const path of ['../', '/outside']) {
      await expect(
        listCodeFiles(session, { directory: path, maxEntries: 5 }),
      ).rejects.toMatchObject({ reason: 'path-refused' });
    }
    await expect(listCodeFiles(session, { maxEntries: 0 })).rejects.toThrow(/maxEntries/);
    await expect(listCodeFiles(session, { maxEntries: 129 })).rejects.toThrow(/maxEntries/);
    await expect(
      listCodeFiles(session, { maxEntries: 5, signal: AbortSignal.abort() }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(stat).not.toHaveBeenCalled();
    await expect(
      listCodeFiles(session, { directory: 'outward', maxEntries: 5 }),
    ).rejects.toMatchObject({ reason: 'path-refused' });
    expect(open).not.toHaveBeenCalled();
    expect(await listCodeFiles(session, { directory: './nested', maxEntries: 5 })).toEqual({
      status: 'listed',
      files: ['ok'],
      truncated: false,
    });
    await expect(listCodeFiles(session, { directory: 'missing', maxEntries: 5 })).rejects.toThrow(
      /could not be listed/,
    );
  } finally {
    await session.stop();
  }
});

it('charges even filtered entries to the scan cap with at most one lookahead', async () => {
  const read = vi.fn(() => ({ name: new Uint8Array(), isFile: () => false }));
  const close = vi.fn();
  const session = await localCodeRunner({
    cwd: parent,
    listFiles: true,
    _fs: {
      ...(await import('node:fs')),
      opendirSync: () => ({ readSync: read, closeSync: close }),
    },
  }).start({ key: 'scan' });
  try {
    expect(await listCodeFiles(session, { maxEntries: 3 })).toEqual({
      status: 'listed',
      files: [],
      truncated: true,
    });
    expect(read).toHaveBeenCalledTimes(4);
    expect(close).toHaveBeenCalledOnce();
  } finally {
    await session.stop();
  }
});

it('counts JSON escapes toward the byte cap and stops reading when the next name cannot fit', async () => {
  const name = new TextEncoder().encode('\x01'.repeat(200));
  const read = vi.fn(() => ({ name, isFile: () => true }));
  const close = vi.fn();
  const session = await localCodeRunner({
    cwd: parent,
    listFiles: true,
    _fs: {
      ...(await import('node:fs')),
      opendirSync: () => ({ readSync: read, closeSync: close }),
    },
  }).start({ key: 'bytes' });
  try {
    const listing = await listCodeFiles(session, { maxEntries: 64 });
    expect(listing).toMatchObject({ status: 'listed', truncated: true });
    if (listing.status !== 'listed') throw new Error('expected a listing');
    expect(listing.files).toHaveLength(13);
    expect(new TextEncoder().encode(JSON.stringify(listing.files)).length).toBeLessThanOrEqual(
      16 * 1024,
    );
    expect(read).toHaveBeenCalledTimes(14);
    expect(close).toHaveBeenCalledOnce();
  } finally {
    await session.stop();
  }
});

it('refuses a workspace address rebound to its host parent', async () => {
  writeFileSync(join(parent, 'host.txt'), 'host');
  const session = await localCodeRunner({ cwd: parent, listFiles: true }).start({ key: 'rebound' });
  try {
    const [staged] = await session.stageInputs!([{ name: 'dataset', data: '' }]);
    const workspace = dirname(dirname(staged!.path));
    const preserved = join(parent, 'preserved');
    renameSync(workspace, preserved);
    symlinkSync(parent, workspace, 'dir');
    try {
      await expect(listCodeFiles(session, { maxEntries: 8 })).rejects.toMatchObject({
        reason: 'path-refused',
      });
    } finally {
      rmSync(workspace);
      renameSync(preserved, workspace);
    }
  } finally {
    await session.stop();
  }
});

it('uses the same workspace ownership for every opted-in verb and leaves a replacement on stop', async () => {
  const session = await localCodeRunner({ cwd: parent, listFiles: true, commands: true }).start({
    key: 'owner',
  });
  const original = (await session.execute({ code: 'console.log(process.cwd())' })).stdout.trim();
  const preserved = join(parent, 'original-workspace');
  renameSync(original, preserved);
  const fs = await import('node:fs');
  fs.mkdirSync(original);
  const sentinel = join(original, 'replacement.txt');
  writeFileSync(sentinel, 'synthetic replacement');
  const observed = await Promise.allSettled([
    listCodeFiles(session, { maxEntries: 8 }),
    session.readFile!('replacement.txt', { maxBytes: 64 }),
    session.stageInputs!([{ name: 'new-input', data: 'synthetic' }]),
    session.execute({ code: "console.log('ordinary-evaluation')" }),
    session.runCommand!('printf ordinary-command'),
  ]);
  await session.stop();
  expect(observed.map((result) => result.status)).toEqual(Array(5).fill('rejected'));
  expect(fs.existsSync(sentinel)).toBe(true);
  expect(fs.existsSync(preserved)).toBe(true);
});

it('restages a named input while preserving an unrelated output of the same name', async () => {
  const session = await localCodeRunner({ cwd: parent, listFiles: true }).start({
    key: 'collision',
  });
  try {
    const produced = await session.execute({
      code: "require('node:fs').writeFileSync('dataset', 'output')",
    });
    expect(produced.ok).toBe(true);
    const [first] = await session.stageInputs!([{ name: 'dataset', data: 'first input' }]);
    const [second] = await session.stageInputs!([{ name: 'dataset', data: 'second input' }]);
    expect(first!.path).toBe(second!.path);
    const report = await session.execute({
      code: "const fs = require('node:fs'); const input = JSON.parse(process.env.AF_STAGED_INPUTS).dataset; console.log(fs.readFileSync(input, 'utf8'));",
    });
    expect(report.stdout.trim()).toBe('second input');
    const output = await session.readFile!('dataset', { maxBytes: 32 });
    expect(new TextDecoder().decode(output.data as Uint8Array)).toBe('output');
  } finally {
    await session.stop();
  }
});
