import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Activity } from 'react';

import { UpdatedFilesDiffModal } from '../UpdatedFilesDiffModal';

import type { UpdatedFile } from '@common/types';

import { render } from '@/__tests__/render';

const api = vi.hoisted(() => ({ getUpdatedFileDiff: vi.fn() }));
vi.mock('@/contexts/ApiContext', () => ({ useApi: () => api }));
vi.mock('@/components/common/DiffViewer', () => ({
  PierreDiffViewer: ({ udiff }: { udiff: string }) => <div>{udiff}</div>,
}));

const initialFile: UpdatedFile = { path: 'src/a.ts', additions: 1, deletions: 1, mtimeMs: 1000 };

const modal = (open: boolean, ...files: UpdatedFile[]) => (
  <Activity mode={open ? 'visible' : 'hidden'}>
    <UpdatedFilesDiffModal groups={[{ id: null, files }]} initialFile={initialFile} onClose={vi.fn()} baseDir="/base" taskId="task-1" />
  </Activity>
);

describe('UpdatedFilesDiffModal cache', () => {
  it('reuses unchanged diffs but refreshes same-count edits made while hidden', async () => {
    api.getUpdatedFileDiff.mockResolvedValueOnce('original patch').mockResolvedValue('updated patch');
    const { rerender } = render(modal(true, initialFile));
    expect(await screen.findByText('original patch')).toBeInTheDocument();

    rerender(modal(false, initialFile));
    rerender(modal(true, { ...initialFile }));
    expect(await screen.findByText('original patch')).toBeInTheDocument();
    expect(api.getUpdatedFileDiff).toHaveBeenCalledTimes(1);

    const edited = { ...initialFile, mtimeMs: 2000 };
    rerender(modal(false, edited));
    rerender(modal(true, edited));
    expect(screen.queryByText('original patch')).not.toBeInTheDocument();
    expect(await screen.findByText('updated patch')).toBeInTheDocument();
    expect(api.getUpdatedFileDiff).toHaveBeenCalledTimes(2);
  });

  it('shows the first remaining diff and resets navigation when the selected file disappears', async () => {
    const second = { ...initialFile, path: 'src/b.ts' };
    const third = { ...initialFile, path: 'src/c.ts' };
    api.getUpdatedFileDiff.mockImplementation(async (_baseDir, _taskId, path) => `patch for ${path}`);
    const { rerender } = render(modal(true, initialFile, second, third));
    expect(await screen.findByText('patch for src/a.ts')).toBeInTheDocument();

    rerender(modal(true, second, third));
    expect(await screen.findByText('patch for src/b.ts')).toBeInTheDocument();
    expect(screen.getByText('1 / 2')).toBeInTheDocument();
  });
});
