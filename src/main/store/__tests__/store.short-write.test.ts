import fs from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const MAX_BYTES_PER_WRITE = 4096;

// `atomically` keeps its own reference to fs.writeSync when it is first loaded, so the short write
// has to be in place before `conf` is imported. Like the OS on a nearly full disk, it writes less
// than requested and reports how much it wrote.
const writeShort = (fd: number, data: string | Uint8Array, ...args: unknown[]): number => {
  const isText = typeof data === 'string';
  const buffer = isText ? Buffer.from(data, args[1] as BufferEncoding) : data;
  const offset = isText ? 0 : ((args[0] as number | undefined) ?? 0);
  const length = isText ? buffer.length : ((args[1] as number | undefined) ?? buffer.length - offset);
  const position = (isText ? args[0] : args[2]) as number | null;
  return originalWriteSync(fd, buffer, offset, Math.min(length, MAX_BYTES_PER_WRITE), position);
};
const originalWriteSync = fs.writeSync;

describe('config file with short writes', () => {
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'aiderdesk-short-write-'));
    vi.resetModules();
    vi.spyOn(fs, 'writeSync').mockImplementation(writeShort as typeof fs.writeSync);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(directory, { recursive: true, force: true });
  });

  it('saves the whole file when the OS accepts it in pieces', async () => {
    const { default: Conf } = await import('conf');
    const store = new Conf<{ text: string }>({ cwd: directory });
    const text = 'é'.repeat(MAX_BYTES_PER_WRITE * 2);

    store.set('text', text);

    expect(fs.writeSync).toHaveBeenCalled();
    expect(JSON.parse(await readFile(store.path, 'utf8'))).toEqual({ text });
  });
});
