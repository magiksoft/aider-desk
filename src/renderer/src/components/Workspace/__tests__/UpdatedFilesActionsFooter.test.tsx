import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { TaskGitStatus } from '@common/types';

import { UpdatedFilesActionsFooter } from '../UpdatedFilesActionsFooter';

import { invokeAction } from '@/stores/actionsStore';
import { useTaskGitStatus } from '@/hooks/useTaskGitStatus';
import { useCommitChanges } from '@/hooks/useCommitChanges';
import { useGitBusy, useGitMainBranchName, useGitSyncCommits } from '@/stores/gitStateStore';

vi.mock('@/stores/actionsStore', () => ({ invokeAction: vi.fn() }));
vi.mock('@/hooks/useTaskGitStatus', () => ({ useTaskGitStatus: vi.fn() }));
vi.mock('@/hooks/useCommitChanges', () => ({ useCommitChanges: vi.fn() }));
vi.mock('@/stores/gitStateStore', () => ({ useGitSyncCommits: vi.fn(), useGitBusy: vi.fn(() => false), useGitMainBranchName: vi.fn(() => null) }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, options?: { branch?: string }) => (options?.branch ? `${key}:${options.branch}` : key) }),
}));

const mockInvokeAction = vi.mocked(invokeAction);
const mockUseTaskGitStatus = vi.mocked(useTaskGitStatus);
const mockUseCommitChanges = vi.mocked(useCommitChanges);
const mockUseGitSyncCommits = vi.mocked(useGitSyncCommits);

const emptySyncCommits = { outgoing: { count: 0, commits: [] }, incoming: { count: 0, commits: [] } };

const createWorktreeStatus = (overrides: Partial<TaskGitStatus> = {}): TaskGitStatus => ({
  currentBranch: 'worktree-task-1',
  uncommittedFiles: { count: 0, files: [] },
  rebaseState: { inProgress: false, hasUnmergedPaths: false },
  worktree: {
    baseBranch: 'main',
    targetBranch: 'main',
    aheadCommits: { count: 0, commits: [] },
    predictedConflicts: { hasConflicts: false },
  },
  ...overrides,
});

const setupMocks = ({ status, incomingCount = 0, isCommitting = false }: { status: TaskGitStatus | null; incomingCount?: number; isCommitting?: boolean }) => {
  mockUseTaskGitStatus.mockReturnValue({ taskGitStatus: status } as ReturnType<typeof useTaskGitStatus>);
  mockUseGitSyncCommits.mockReturnValue({
    ...emptySyncCommits,
    incoming: { count: incomingCount, commits: [] },
  } as ReturnType<typeof useGitSyncCommits>);
  mockUseCommitChanges.mockReturnValue({ isCommitting, commit: vi.fn(), cancelCommit: vi.fn() } as ReturnType<typeof useCommitChanges>);
};

const defaultProps = { baseDir: '/project', taskId: 'task-1', taskDir: '/project' };

describe('UpdatedFilesActionsFooter', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = vi.fn();
        unobserve = vi.fn();
        disconnect = vi.fn();
      },
    );
    mockInvokeAction.mockClear();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('renders nothing in local mode (no worktree status)', () => {
    setupMocks({ status: { currentBranch: 'main', uncommittedFiles: { count: 2, files: [] }, rebaseState: { inProgress: false, hasUnmergedPaths: false } } });

    const { container } = render(<UpdatedFilesActionsFooter {...defaultProps} />);

    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing while a rebase is in progress', () => {
    setupMocks({ status: createWorktreeStatus({ rebaseState: { inProgress: true, hasUnmergedPaths: false } }) });

    const { container } = render(<UpdatedFilesActionsFooter {...defaultProps} />);

    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing for a clean worktree without a merge state', () => {
    setupMocks({ status: createWorktreeStatus() });

    const { container } = render(<UpdatedFilesActionsFooter {...defaultProps} />);

    expect(container).toBeEmptyDOMElement();
  });

  it('offers a standalone rebase button when the worktree is only behind its base', () => {
    setupMocks({ status: createWorktreeStatus(), incomingCount: 3 });
    render(<UpdatedFilesActionsFooter {...defaultProps} />);

    expect(screen.getByRole('button', { name: 'worktree.rebaseFromCurrentBranch:main' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'splitButton.moreActions' })).not.toBeInTheDocument();
  });

  it('uses the main branch when the worktree has no base branch', () => {
    const status = createWorktreeStatus();
    status.worktree!.baseBranch = '';
    setupMocks({ status, incomingCount: 1 });
    vi.mocked(useGitMainBranchName).mockReturnValueOnce('develop');
    render(<UpdatedFilesActionsFooter {...defaultProps} />);

    fireEvent.click(screen.getByRole('button', { name: 'worktree.rebaseFromCurrentBranch:develop' }));
    expect(mockInvokeAction).toHaveBeenCalledWith('git.worktree.rebase');
  });

  it('omits rebase without a known branch but retains available merge actions', () => {
    const status = createWorktreeStatus();
    status.worktree!.baseBranch = '';
    setupMocks({ status, incomingCount: 1 });
    const { container, rerender } = render(<UpdatedFilesActionsFooter {...defaultProps} />);
    expect(container).toBeEmptyDOMElement();

    setupMocks({ status: { ...status, uncommittedFiles: { count: 1, files: ['a.ts'] } }, incomingCount: 1 });
    rerender(<UpdatedFilesActionsFooter {...defaultProps} />);
    expect(screen.getByRole('button', { name: 'worktree.mergeAndSwitchToLocal' })).toBeEnabled();
  });

  it('prioritizes rebase over merge when behind with pending work', () => {
    setupMocks({ status: createWorktreeStatus({ uncommittedFiles: { count: 1, files: ['a.ts'] } }), incomingCount: 1 });
    render(<UpdatedFilesActionsFooter {...defaultProps} />);

    expect(screen.getByRole('button', { name: 'worktree.rebaseFromCurrentBranch:main' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'splitButton.moreActions' }));
    expect(screen.getByRole('menuitem', { name: 'worktree.mergeAndSwitchToLocal' })).toBeInTheDocument();
  });

  it('disables the standalone rebase button during a Git operation', () => {
    setupMocks({ status: createWorktreeStatus(), incomingCount: 1 });
    vi.mocked(useGitBusy).mockReturnValueOnce(true);
    render(<UpdatedFilesActionsFooter {...defaultProps} />);

    expect(screen.getByRole('button', { name: 'worktree.rebaseFromCurrentBranch:main' })).toBeDisabled();
  });

  it('offers merge and switch to local as primary action when ahead of base', () => {
    setupMocks({
      status: createWorktreeStatus({
        worktree: { baseBranch: 'main', targetBranch: 'main', aheadCommits: { count: 2, commits: [] }, predictedConflicts: { hasConflicts: false } },
      }),
    });

    render(<UpdatedFilesActionsFooter {...defaultProps} />);

    expect(screen.getByRole('button', { name: 'worktree.mergeAndSwitchToLocal' })).toBeInTheDocument();
  });

  it('offers merge and switch to local as primary action with uncommitted changes only', () => {
    setupMocks({ status: createWorktreeStatus({ uncommittedFiles: { count: 2, files: ['a.ts'] } }) });

    render(<UpdatedFilesActionsFooter {...defaultProps} />);

    expect(screen.getByRole('button', { name: 'worktree.mergeAndSwitchToLocal' })).toBeInTheDocument();
  });

  it('offers switch to local as primary action after a merge', () => {
    setupMocks({ status: createWorktreeStatus() });

    render(<UpdatedFilesActionsFooter {...defaultProps} hasLastMergeState />);

    expect(screen.getByRole('button', { name: 'workingMode.switchToLocal' })).toBeInTheDocument();
  });

  it('invokes the rebase action when the primary button is clicked', () => {
    setupMocks({ status: createWorktreeStatus(), incomingCount: 3 });

    render(<UpdatedFilesActionsFooter {...defaultProps} />);

    fireEvent.click(screen.getByRole('button', { name: 'worktree.rebaseFromCurrentBranch:main' }));

    expect(mockInvokeAction).toHaveBeenCalledWith('git.worktree.rebase');
  });

  it('invokes the local working mode action when merge and switch to local is clicked', () => {
    setupMocks({ status: createWorktreeStatus({ uncommittedFiles: { count: 2, files: ['a.ts'] } }) });

    render(<UpdatedFilesActionsFooter {...defaultProps} />);

    fireEvent.click(screen.getByRole('button', { name: 'worktree.mergeAndSwitchToLocal' }));

    expect(mockInvokeAction).toHaveBeenCalledWith('task.workingMode.local');
  });

  it('exposes merge alternatives in the dropdown and invokes their actions', () => {
    setupMocks({ status: createWorktreeStatus({ uncommittedFiles: { count: 2, files: ['a.ts'] } }) });

    render(<UpdatedFilesActionsFooter {...defaultProps} />);

    fireEvent.click(screen.getByRole('button', { name: 'splitButton.moreActions' }));

    expect(screen.getByRole('menuitem', { name: 'worktree.mergeIntoBranch' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'worktree.squashIntoBranch' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'worktree.applyUncommittedChanges' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('menuitem', { name: 'worktree.squashIntoBranch' }));

    expect(mockInvokeAction).toHaveBeenCalledWith('git.worktree.squash');
  });

  it('omits apply uncommitted changes when there are no uncommitted files', () => {
    setupMocks({
      status: createWorktreeStatus({
        worktree: { baseBranch: 'main', targetBranch: 'main', aheadCommits: { count: 2, commits: [] }, predictedConflicts: { hasConflicts: false } },
      }),
    });

    render(<UpdatedFilesActionsFooter {...defaultProps} />);

    fireEvent.click(screen.getByRole('button', { name: 'splitButton.moreActions' }));

    expect(screen.getByRole('menuitem', { name: 'worktree.mergeIntoBranch' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'worktree.applyUncommittedChanges' })).not.toBeInTheDocument();
  });

  it('exposes revert last merge in the dropdown when a merge state exists', () => {
    setupMocks({
      status: createWorktreeStatus({
        worktree: { baseBranch: 'main', targetBranch: 'main', aheadCommits: { count: 2, commits: [] }, predictedConflicts: { hasConflicts: false } },
      }),
    });

    render(<UpdatedFilesActionsFooter {...defaultProps} hasLastMergeState />);

    fireEvent.click(screen.getByRole('button', { name: 'splitButton.moreActions' }));

    expect(screen.getByRole('menuitem', { name: 'worktree.revertLastMerge' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('menuitem', { name: 'worktree.revertLastMerge' }));

    expect(mockInvokeAction).toHaveBeenCalledWith('git.worktree.revert');
  });

  it('offers revert as an alternative to switching to local after a clean merge', () => {
    setupMocks({ status: createWorktreeStatus() });

    render(<UpdatedFilesActionsFooter {...defaultProps} hasLastMergeState />);

    expect(screen.getByRole('button', { name: 'workingMode.switchToLocal' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'splitButton.moreActions' }));
    expect(screen.getByRole('menuitem', { name: 'worktree.revertLastMerge' })).toBeInTheDocument();
  });

  it('disables the actions while a commit is in progress', () => {
    setupMocks({ status: createWorktreeStatus({ uncommittedFiles: { count: 2, files: ['a.ts'] } }), isCommitting: true });

    render(<UpdatedFilesActionsFooter {...defaultProps} />);

    expect(screen.getByRole('button', { name: 'worktree.mergeAndSwitchToLocal' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'splitButton.moreActions' })).toBeDisabled();
  });
});
