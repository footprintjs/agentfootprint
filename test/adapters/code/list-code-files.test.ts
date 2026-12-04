import { expect, it, vi } from 'vitest';
import { listCodeFiles, type CodeFileListing, type CodeSession } from '../../../src/index.js';

function foreignSession(result: unknown) {
  const listFiles = vi
    .fn<NonNullable<CodeSession['listFiles']>>()
    .mockResolvedValue(result as CodeFileListing);
  const session: CodeSession = {
    id: 'fixture',
    execute: vi.fn(async () => ({ stdout: '', stderr: '' })),
    stop: vi.fn(async () => undefined),
    listFiles,
  };
  return { session, listFiles };
}

it('caps a 5,000-name provider result and normalizes its malformed truncation flag', async () => {
  const names = Array.from({ length: 5_000 }, (_, index) => `file-${index}`);
  const unadmitted = vi.fn(() => 'unadmitted');
  Object.defineProperty(names, '2', { get: unadmitted });
  const { session, listFiles } = foreignSession({ files: names, truncated: 'no' });
  await expect(listCodeFiles(session, { maxEntries: 2 })).resolves.toEqual({
    status: 'listed',
    files: ['file-0', 'file-1'],
    truncated: true,
  });
  expect(listFiles).toHaveBeenCalledOnce();
  expect(unadmitted).not.toHaveBeenCalled();
});

it.each([false, true])(
  'copies an ordinary listing and preserves its %s flag',
  async (truncated) => {
    const files = ['second.txt', 'first.txt'];
    const { session, listFiles } = foreignSession({ files, truncated });
    const options = { directory: '.', maxEntries: 2 };
    const listing = await listCodeFiles(session, options);
    expect(listFiles).toHaveBeenCalledWith(options);
    expect(listFiles.mock.contexts).toEqual([session]);
    expect(listing).toEqual({ status: 'listed', files: ['second.txt', 'first.txt'], truncated });
    files[0] = 'changed';
    expect(listing).toEqual({ status: 'listed', files: ['second.txt', 'first.txt'], truncated });
  },
);

it('keeps a usable result but reports incompleteness when only the flag is unknown', async () => {
  const { session } = foreignSession({ files: ['one'], truncated: 'no' });
  await expect(listCodeFiles(session, { maxEntries: 5 })).resolves.toEqual({
    status: 'listed',
    files: ['one'],
    truncated: true,
  });
});

it.each(['\x01'.repeat(2_730), 'é'.repeat(8_190)])(
  'preserves names at the exact UTF-8 array budget and omits a whole overflowing name',
  async (name) => {
    expect(new TextEncoder().encode(JSON.stringify([name]))).toHaveLength(16_384);
    const exact = foreignSession({ files: [name], truncated: false });
    const over = foreignSession({ files: [name, 'x'], truncated: false });
    await expect(listCodeFiles(exact.session, { maxEntries: 2 })).resolves.toEqual({
      status: 'listed',
      files: [name],
      truncated: false,
    });
    await expect(listCodeFiles(over.session, { maxEntries: 2 })).resolves.toEqual({
      status: 'listed',
      files: [name],
      truncated: true,
    });
  },
);

it('charges escaped bytes even when the decoded name is below the array budget', async () => {
  const { session } = foreignSession({ files: ['\x01'.repeat(2_731)], truncated: false });
  await expect(listCodeFiles(session, { maxEntries: 1 })).resolves.toEqual({
    status: 'listed',
    files: [],
    truncated: true,
  });
});

it('omits an individually oversized name and keeps the earlier prefix', async () => {
  const { session } = foreignSession({
    files: ['first', 'x'.repeat(100_000), 'last'],
    truncated: false,
  });
  await expect(listCodeFiles(session, { maxEntries: 128 })).resolves.toEqual({
    status: 'listed',
    files: ['first'],
    truncated: true,
  });
});

it.each([0, 129, 1.5, NaN])(
  'rejects an invalid count %s before contacting a provider',
  async (maxEntries) => {
    const { session, listFiles } = foreignSession({ files: [], truncated: false });
    await expect(listCodeFiles(session, { maxEntries })).rejects.toThrow(/maxEntries/);
    expect(listFiles).not.toHaveBeenCalled();
  },
);

it('retains the accepted count while the provider is running', async () => {
  const options = { maxEntries: 1 };
  const result = { files: ['first', 'second'], truncated: false };
  const { session, listFiles } = foreignSession(result);
  listFiles.mockImplementationOnce(async () => {
    options.maxEntries = 2;
    return result;
  });
  await expect(listCodeFiles(session, options)).resolves.toEqual({
    status: 'listed',
    files: ['first'],
    truncated: true,
  });
});

it.each([null, { files: 'name', truncated: false }, { files: [123], truncated: false }])(
  'rejects an unusable provider listing',
  async (malformed) => {
    const { session } = foreignSession(malformed);
    await expect(listCodeFiles(session, { maxEntries: 5 })).rejects.toThrow(
      /invalid file listing/i,
    );
  },
);

it('accepts class-backed provider results and samples each admitted name once', async () => {
  const read = vi.fn(() => 'ordinary');
  const files = [''];
  Object.defineProperty(files, '0', { get: read });
  class Listing {
    get files() {
      return files;
    }
    get truncated() {
      return false;
    }
  }
  const { session } = foreignSession(new Listing());
  await expect(listCodeFiles(session, { maxEntries: 1 })).resolves.toEqual({
    status: 'listed',
    files: ['ordinary'],
    truncated: false,
  });
  expect(read).toHaveBeenCalledOnce();
});
