import { ReactNode } from 'react';
import { FaArrowsRotate, FaCodeMerge, FaCompress, FaFileLines } from 'react-icons/fa6';
import { TbDeviceImacDown } from 'react-icons/tb';
import { MdUndo } from 'react-icons/md';
import { useTranslation } from 'react-i18next';

import { SplitButton, SplitButtonAction } from '@/components/common/SplitButton';
import { Button } from '@/components/common/Button';
import { invokeAction } from '@/stores/actionsStore';
import { useGitBusy, useGitMainBranchName, useGitSyncCommits } from '@/stores/gitStateStore';
import { useTaskGitStatus } from '@/hooks/useTaskGitStatus';
import { useCommitChanges } from '@/hooks/useCommitChanges';

const createAction = (id: string, label: string, icon: ReactNode): SplitButtonAction => ({ id, label, icon, onClick: () => invokeAction(id) });

type Props = {
  baseDir: string;
  taskId: string;
  taskDir: string;
  hasLastMergeState?: boolean;
};

export const UpdatedFilesActionsFooter = ({ baseDir, taskId, taskDir, hasLastMergeState }: Props) => {
  const { t } = useTranslation();
  const { taskGitStatus } = useTaskGitStatus(baseDir, taskId, taskDir);
  const syncCommits = useGitSyncCommits(taskDir);
  const mainBranchName = useGitMainBranchName(taskDir);
  const gitBusy = useGitBusy(taskDir);
  const { isCommitting } = useCommitChanges(baseDir, taskId);

  if (!taskGitStatus?.worktree || taskGitStatus.rebaseState.inProgress) {
    return null;
  }

  const rebaseBranch = taskGitStatus.worktree.baseBranch || mainBranchName;
  const hasUncommitted = taskGitStatus.uncommittedFiles.count > 0;
  const hasChanges = taskGitStatus.worktree.aheadCommits.count > 0 || hasUncommitted;
  const actions: SplitButtonAction[] = [];

  if (syncCommits.incoming.count > 0 && rebaseBranch) {
    actions.push(
      createAction('git.worktree.rebase', t('worktree.rebaseFromCurrentBranch', { branch: rebaseBranch }), <FaArrowsRotate className="w-2.5 h-2.5" />),
    );
  }

  if (hasChanges) {
    actions.push(
      createAction('task.workingMode.local', t('worktree.mergeAndSwitchToLocal'), <TbDeviceImacDown className="w-2.5 h-2.5" />),
      createAction('git.worktree.merge', t('worktree.mergeIntoBranch'), <FaCodeMerge className="w-2.5 h-2.5" />),
      createAction('git.worktree.squash', t('worktree.squashIntoBranch'), <FaCompress className="w-2.5 h-2.5" />),
    );
    if (hasUncommitted) {
      actions.push(createAction('git.worktree.applyUncommitted', t('worktree.applyUncommittedChanges'), <FaFileLines className="w-2.5 h-2.5" />));
    }
  } else if (hasLastMergeState && actions.length === 0) {
    actions.push(createAction('task.workingMode.local', t('workingMode.switchToLocal'), <TbDeviceImacDown className="w-2.5 h-2.5" />));
  }

  if (hasLastMergeState) {
    actions.push(createAction('git.worktree.revert', t('worktree.revertLastMerge'), <MdUndo className="w-2.5 h-2.5" />));
  }

  const [primary, ...secondary] = actions;
  if (!primary) {
    return null;
  }

  const disabled = isCommitting || gitBusy;
  const primaryContent = (
    <>
      {primary.icon}
      <span className="truncate">{primary.label}</span>
    </>
  );

  return (
    <div className="flex justify-center shrink-0 border-t border-border-dark bg-bg-primary-light-strong px-2 py-1.5">
      {secondary.length > 0 ? (
        <SplitButton
          actions={secondary}
          size="2xs"
          variant="text"
          color="tertiary"
          containerClassName="min-w-0"
          className="min-w-0"
          onClick={primary.onClick}
          disabled={disabled}
        >
          {primaryContent}
        </SplitButton>
      ) : (
        <Button size="2xs" variant="text" color="tertiary" className="min-w-0" onClick={primary.onClick} disabled={disabled}>
          {primaryContent}
        </Button>
      )}
    </div>
  );
};
