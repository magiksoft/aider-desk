import { MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { HiPlus, HiOutlineFolderRemove } from 'react-icons/hi';
import { RiFolderTransferLine } from 'react-icons/ri';

import { TaskGroupMenu } from './useTaskGroups';
import { SubmenuProps, TaskMenuSubmenu, TaskSubmenu } from './TaskMenuSubmenu';

import { Tooltip } from '@/components/ui/Tooltip';

const buttonClass = 'flex w-full items-center gap-2 px-2 py-1 text-left text-2xs text-text-primary hover:bg-bg-tertiary disabled:opacity-50';

type Props = SubmenuProps & {
  menu: TaskGroupMenu;
  taskIds: string[];
  onClose: () => void;
};

export const TaskGroupMenuItems = ({ menu, taskIds, onClose, ...submenu }: Props) => {
  const { t } = useTranslation();
  const selected = new Set(taskIds);
  const canRemove = menu.groups.some((group) => group.taskIds.some((id) => selected.has(id)));
  const handleRemove = (event: MouseEvent) => {
    event.stopPropagation();
    onClose();
    menu.move(taskIds, null);
  };
  const handleCreate = () => {
    onClose();
    menu.create(taskIds);
  };

  return (
    <>
      <TaskMenuSubmenu {...submenu} type={TaskSubmenu.Group} icon={<RiFolderTransferLine className="size-4" />} label={t('taskSidebar.groups.move')}>
        {menu.groups.map((group) => {
          const handleMove = () => {
            onClose();
            menu.move(taskIds, group.id);
          };
          const current = taskIds.every((id) => group.taskIds.includes(id));
          return (
            <Tooltip key={group.id} content={group.name} delayDuration={1000}>
              <button type="button" className={buttonClass} disabled={current} onClick={handleMove}>
                <span className="mx-0.5 size-3 shrink-0 rounded-sm ring-1 ring-border-default" style={{ backgroundColor: group.color }} />
                <span className="truncate">{group.name}</span>
              </button>
            </Tooltip>
          );
        })}
        <button type="button" className={buttonClass} onClick={handleCreate}>
          <HiPlus className="size-4 shrink-0" /> {t('taskSidebar.groups.createNew')}
        </button>
      </TaskMenuSubmenu>
      {canRemove && (
        <li>
          <button type="button" className={buttonClass} onClick={handleRemove}>
            <HiOutlineFolderRemove className="size-4 shrink-0" /> {t('projectTabs.groups.remove')}
          </button>
        </li>
      )}
    </>
  );
};
