import { DEFAULT_PROJECT_TAB_GROUP_COLOR } from '@common/types';
import { useTranslation } from 'react-i18next';

import { TaskGroupControls } from './useTaskGroups';

import { GroupDialog } from '@/components/project/GroupDialog';

type Props = {
  controls: TaskGroupControls;
};

export const TaskGroupDialogs = ({ controls }: Props) => {
  const { t } = useTranslation();
  const { dialog, close, saveDetails } = controls;
  if (!dialog) {
    return null;
  }
  const group = dialog.type === 'edit' ? dialog.group : undefined;
  return (
    <GroupDialog
      title={t(group ? 'taskSidebar.groups.edit' : 'taskSidebar.groups.create')}
      initialName={group?.name ?? ''}
      initialColor={group?.color ?? DEFAULT_PROJECT_TAB_GROUP_COLOR}
      pending={false}
      onSave={saveDetails}
      onCancel={close}
    />
  );
};
