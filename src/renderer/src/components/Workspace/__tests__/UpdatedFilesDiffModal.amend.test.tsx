import { act, fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Activity } from 'react';

import { UpdatedFilesDiffModal, type DiffModalGroup } from '../UpdatedFilesDiffModal';

import type { UpdatedFile } from '@common/types';

import { render } from '@/__tests__/render';

const api = vi.hoisted(() => ({ getTaskGitStatus: vi.fn(), getUpdatedFileDiff: vi.fn().mockResolvedValue('') }));
vi.mock('@/contexts/ApiContext', () => ({ useApi: () => api }));

const mkFile = (path: string): UpdatedFile => ({ path, additions: 1, deletions: 0 }) as UpdatedFile;

const groups: DiffModalGroup[] = [{ id: null, files: [mkFile('src/a.ts')] }];

const Harness = ({ open }: { open: boolean }) => (
  <Activity mode={open ? 'visible' : 'hidden'}>
    <UpdatedFilesDiffModal groups={groups} initialFile={groups[0].files[0]} onClose={vi.fn()} baseDir="/base" taskId="task-1" />
  </Activity>
);

describe('UpdatedFilesDiffModal amend prefill', () => {
  it('prefills the commit message with the last commit message when amend is checked and clears it when unchecked', async () => {
    api.getTaskGitStatus.mockResolvedValue({
      currentBranch: 'main',
      uncommittedFiles: { count: 0, files: [] },
      rebaseState: { inProgress: false, hasUnmergedPaths: false },
      lastCommit: { hash: 'abc123', message: 'feat: add login' },
    });

    const { rerender } = render(<Harness open={false} />);
    await act(async () => {
      rerender(<Harness open={true} />);
    });

    await vi.waitFor(() => {
      expect(screen.getByText('contextFiles.amend')).toBeInTheDocument();
    });

    await act(async () => {
      fireEvent.click(screen.getByText('contextFiles.amend'));
    });

    expect(screen.getByPlaceholderText('contextFiles.commitMessagePlaceholderAmend')).toHaveValue('feat: add login');

    fireEvent.click(screen.getByText('contextFiles.amend'));

    expect(screen.getByPlaceholderText('contextFiles.commitMessagePlaceholder')).toHaveValue('');
  });

  it('prefills the full multi-line commit message including body and trailers', async () => {
    const fullMessage = 'feat: add login\n\nLonger explanation.\n\nCo-authored-by: Someone <s@e.com>';
    api.getTaskGitStatus.mockResolvedValue({
      currentBranch: 'main',
      uncommittedFiles: { count: 0, files: [] },
      rebaseState: { inProgress: false, hasUnmergedPaths: false },
      lastCommit: { hash: 'abc123', message: fullMessage },
    });

    const { rerender } = render(<Harness open={false} />);
    await act(async () => {
      rerender(<Harness open={true} />);
    });

    await vi.waitFor(() => {
      expect(screen.getByText('contextFiles.amend')).toBeInTheDocument();
    });

    await act(async () => {
      fireEvent.click(screen.getByText('contextFiles.amend'));
    });

    expect(screen.getByPlaceholderText('contextFiles.commitMessagePlaceholderAmend')).toHaveValue(fullMessage);
  });

  it('keeps a user-edited message when amend is unchecked', async () => {
    api.getTaskGitStatus.mockResolvedValue({
      currentBranch: 'main',
      uncommittedFiles: { count: 0, files: [] },
      rebaseState: { inProgress: false, hasUnmergedPaths: false },
      lastCommit: { hash: 'abc123', message: 'feat: add login' },
    });

    const { rerender } = render(<Harness open={false} />);
    await act(async () => {
      rerender(<Harness open={true} />);
    });

    await vi.waitFor(() => {
      expect(screen.getByText('contextFiles.amend')).toBeInTheDocument();
    });

    await act(async () => {
      fireEvent.click(screen.getByText('contextFiles.amend'));
    });

    expect(screen.getByPlaceholderText('contextFiles.commitMessagePlaceholderAmend')).toHaveValue('feat: add login');

    fireEvent.change(screen.getByPlaceholderText('contextFiles.commitMessagePlaceholderAmend'), { target: { value: 'feat: edited by me' } });
    fireEvent.click(screen.getByText('contextFiles.amend'));

    expect(screen.getByPlaceholderText('contextFiles.commitMessagePlaceholder')).toHaveValue('feat: edited by me');
  });
});
