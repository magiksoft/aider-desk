import { mkdtemp, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { simpleGit } from 'simple-git';

import { GitManager } from '../git-manager';

vi.unmock('fs');
vi.unmock('path');

describe('GitManager getLastCommit', () => {
  let root: string;
  let manager: GitManager;

  beforeEach(async () => {
    vi.stubEnv('GIT_INDEX_FILE', undefined);
    root = await mkdtemp(join(tmpdir(), 'aiderdesk-last-commit-'));
    manager = new GitManager();
  });

  afterEach(async () => {
    try {
      await rm(root, { recursive: true, force: true });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('returns the full raw message including body and trailers', async () => {
    const git = simpleGit(root);
    await git.init();
    await git.addConfig('user.name', 'Test');
    await git.addConfig('user.email', 'test@example.invalid');
    await writeFile(join(root, 'file.txt'), 'content');
    await git.add('file.txt');
    const message = 'feat: add login\n\nLonger explanation of the change.\n\nCo-authored-by: Someone <someone@example.invalid>';
    await git.commit(message);

    const lastCommit = await manager.getLastCommit(root);

    expect(lastCommit?.hash).toBe((await git.revparse(['HEAD'])).trim());
    expect(lastCommit?.message).toBe(message);
  });

  it('returns undefined for a repository without commits', async () => {
    await simpleGit(root).init();

    await expect(manager.getLastCommit(root)).resolves.toBeUndefined();
  });

  it('returns undefined outside a git repository', async () => {
    await expect(manager.getLastCommit(root)).resolves.toBeUndefined();
  });
});
