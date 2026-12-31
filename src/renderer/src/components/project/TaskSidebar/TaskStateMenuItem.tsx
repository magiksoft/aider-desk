import { isManuallySelectableTaskState } from '@common/task-states';
import { TaskStateDefinition } from '@common/types';
import { useTranslation } from 'react-i18next';
import { RiFlag2Line } from 'react-icons/ri';

import { SubmenuProps, TaskMenuSubmenu, TaskSubmenu } from './TaskMenuSubmenu';

import { getTaskStateLabel } from '@/components/common/TaskStateChip';

type Props = SubmenuProps & {
  definitions: TaskStateDefinition[];
  onStateChange: (state: string) => void;
};

export const TaskStateMenuItem = ({ definitions, onStateChange, ...submenu }: Props) => {
  const { t } = useTranslation();
  return (
    <TaskMenuSubmenu {...submenu} type={TaskSubmenu.State} icon={<RiFlag2Line className="size-4" />} label={t('taskSidebar.changeState')}>
      {definitions.filter(isManuallySelectableTaskState).map(({ id, color }) => {
        const handleClick = () => onStateChange(id);
        return (
          <button
            type="button"
            key={id}
            style={{ color }}
            className="block w-full px-2 py-1 text-left text-2xs text-text-primary hover:bg-bg-tertiary transition-colors"
            onClick={handleClick}
          >
            {getTaskStateLabel(t, id, definitions)}
          </button>
        );
      })}
    </TaskMenuSubmenu>
  );
};
