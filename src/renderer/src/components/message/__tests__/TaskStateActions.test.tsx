/**
 * Tests for local-mode rebase conflict banners in TaskStateActions.
 * When a local task's branch is in a rebase-conflict state, the same interactive
 * actions as in worktree mode (continue / resolve with agent / abort) must be shown.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApplicationAPI } from '@common/api';
import { DefaultTaskState, TaskData, TaskGitStatus } from '@common/types';

vi.mock('@/hooks/useTaskGitStatus', () => ({
  useTaskGitStatus: vi.fn(),
}));

vi.mock('@/contexts/ApiContext', () => ({
  useApi: vi.fn(),
}));

vi.mock('@/components/extensions/useExtensionComponentsWrapper', () => ({
  useExtensionComponentsWrapper: vi.fn(() => ({ components: [], isEmpty: true })),
}));

vi.mock('@/components/extensions/ExtensionComponentRenderer', () => ({
  ExtensionComponentRenderer: () => null,
}));

vi.mock('@/components/Workspace/UpdatedFilesDiffModal', () => ({
  UpdatedFilesDiffModal: vi.fn(() => null),
}));

vi.mock('@/components/extensions/ExtensionComponentWrapper', () => ({
  ExtensionComponentWrapper: vi.fn(() => null),
}));

import { TaskStateActions } from '../TaskStateActions';

import { UpdatedFilesDiffModal } from '@/components/Workspace/UpdatedFilesDiffModal';
import { ExtensionComponentWrapper } from '@/components/extensions/ExtensionComponentWrapper';
import { useApi } from '@/contexts/ApiContext';
import { useTaskGitStatus } from '@/hooks/useTaskGitStatus';

const mockUseTaskGitStatus = vi.mocked(useTaskGitStatus);

type Props = {
  task?: TaskData | null;
  rebaseState: { inProgress: boolean; hasUnmergedPaths: boolean; unmergedFiles?: string[] };
};

const renderWithState = ({ task, rebaseState }: Props) => {
  const status: TaskGitStatus = {
    currentBranch: 'feature',
    uncommittedFiles: { count: 0, files: [] },
    rebaseState,
  };
  mockUseTaskGitStatus.mockReturnValue({ taskGitStatus: status });

  return render(<TaskStateActions projectDir="/project" taskId="task-1" state="in-progress" isArchived={false} task={task ?? null} />);
};

describe('TaskStateActions - local mode rebase banners', () => {
  const mockApi = {
    continueRebase: vi.fn(),
    resolveConflictsWithAgent: vi.fn(),
    abortRebase: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useApi).mockReturnValue(mockApi as unknown as ApplicationAPI);
  });

  it('shows conflict actions with unmerged files for a local task', () => {
    const task = { workingMode: 'local' } as unknown as TaskData;
    renderWithState({
      task,
      rebaseState: { inProgress: true, hasUnmergedPaths: true, unmergedFiles: ['src/a.ts'] },
    });

    fireEvent.click(screen.getByText('worktree.continueRebase'));
    expect(mockApi.continueRebase).toHaveBeenCalledWith('/project', 'task-1');

    fireEvent.click(screen.getByText('worktree.resolveConflictsWithAgent'));
    expect(mockApi.resolveConflictsWithAgent).toHaveBeenCalledWith('/project', 'task-1');

    fireEvent.click(screen.getByText('worktree.abortRebase'));
    expect(mockApi.abortRebase).toHaveBeenCalledWith('/project', 'task-1');
  });

  it('shows only conflict resolution for stash conflicts without an active rebase', () => {
    renderWithState({
      rebaseState: { inProgress: false, hasUnmergedPaths: true, unmergedFiles: ['message.txt'] },
    });

    expect(screen.getByText('git.conflictsDescription')).toBeTruthy();
    expect(screen.getByText('- message.txt')).toBeTruthy();
    expect(screen.queryByText('worktree.continueRebase')).toBeNull();
    expect(screen.queryByText('worktree.abortRebase')).toBeNull();

    fireEvent.click(screen.getByText('worktree.resolveConflictsWithAgent'));
    expect(mockApi.resolveConflictsWithAgent).toHaveBeenCalledWith('/project', 'task-1');
  });

  it('shows resolved-state actions when rebase is in progress without unmerged files', () => {
    renderWithState({ rebaseState: { inProgress: true, hasUnmergedPaths: false } });

    expect(screen.getByText('worktree.rebaseConflictsResolvedDescription', { exact: false }) || screen.queryByText('worktree.continueRebase')).toBeTruthy();
    expect(screen.queryByText('worktree.abortRebase')).toBeTruthy();
  });

  it('shows default actions when the branch has no rebase in progress', () => {
    renderWithState({ rebaseState: { inProgress: false, hasUnmergedPaths: false } });

    expect(screen.queryByText('worktree.continueRebase')).toBeFalsy();
    expect(screen.queryByText('worktree.abortRebase')).toBeFalsy();
  });
});

describe('Ready for Review', () => {
  it.each([true, false])('opens the diff directly with inline actions enabled: %s', async (enabled) => {
    vi.clearAllMocks();
    const file = { path: 'example.ts', additions: 1, deletions: 0 };
    const api = { getUpdatedFiles: vi.fn().mockResolvedValue([file]), executeUIExtensionAction: vi.fn() };
    vi.mocked(useApi).mockReturnValue(api as unknown as ApplicationAPI);
    mockUseTaskGitStatus.mockReturnValue({ taskGitStatus: null });
    vi.mocked(ExtensionComponentWrapper).mockImplementation(({ placement }) =>
      enabled && placement === 'task-state-actions' ? <span data-testid="inline-action" /> : null,
    );
    const done = vi.fn();
    render(<TaskStateActions projectDir="/project" taskId="task-1" state={DefaultTaskState.ReadyForReview} isArchived={false} onMarkAsDone={done} />);
    expect(Boolean(screen.queryByTestId('inline-action'))).toBe(enabled);
    fireEvent.click(await screen.findByText('messages.reviewChanges'));
    expect(vi.mocked(UpdatedFilesDiffModal).mock.calls[0][0]).toMatchObject({ initialFile: file, taskId: 'task-1' });
    expect(api.executeUIExtensionAction).not.toHaveBeenCalled();
    expect(done).not.toHaveBeenCalled();
  });
});
