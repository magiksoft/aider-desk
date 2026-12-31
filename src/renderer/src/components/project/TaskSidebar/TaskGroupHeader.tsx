import { Menu, MenuButton, MenuItem, MenuItems } from '@headlessui/react';
import { clsx } from 'clsx';
import { DragEvent, MouseEvent, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CgSpinner } from 'react-icons/cg';
import { HiPlus } from 'react-icons/hi';
import { FaEllipsisVertical } from 'react-icons/fa6';
import { MdChevronRight, MdPushPin } from 'react-icons/md';

import { TaskGroupControls } from './useTaskGroups';

import { Tooltip } from '@/components/ui/Tooltip';
import { TaskGroupRow } from '@/utils/task-utils';

type Props = {
  row: TaskGroupRow;
  controls: TaskGroupControls;
  searching: boolean;
  onCreateTask?: (groupId: string) => void;
  onDropTasks?: (groupId: string) => void;
};

export const TaskGroupHeader = ({ row, controls, searching, onCreateTask, onDropTasks }: Props) => {
  const { t } = useTranslation();
  const { group, count, collapsed, running } = row;
  const [over, setOver] = useState(false);
  const menuRef = useRef<HTMLButtonElement>(null);
  const name = group?.name ?? t('taskSidebar.groups.pinned');
  const index = group ? controls.groups.indexOf(group) : -1;
  const actions = group
    ? [
        { label: t('taskSidebar.groups.edit'), run: () => controls.edit(group) },
        { label: t('taskSidebar.groups.up'), run: () => controls.reorder(index, index - 1), disabled: index === 0 },
        { label: t('taskSidebar.groups.down'), run: () => controls.reorder(index, index + 1), disabled: index === controls.groups.length - 1 },
        { label: t('taskSidebar.groups.delete'), run: () => controls.remove(group) },
      ]
    : [];
  const createLabel = t('taskSidebar.groups.createTask', { name });
  const handleCreateTask = () => {
    if (group) {
      onCreateTask?.(group.id);
    }
  };
  const handleToggle = () => controls.toggle(group);
  const handleContextMenu = (event: MouseEvent) => {
    event.preventDefault();
    menuRef.current?.click();
  };
  const handleDragOver = (event: DragEvent) => {
    event.stopPropagation();
    if (group && onDropTasks) {
      event.preventDefault();
      setOver(true);
    }
  };
  const handleDragLeave = () => setOver(false);
  const handleDrop = (event: DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setOver(false);
    if (group) {
      onDropTasks?.(group.id);
    }
  };

  return (
    <div
      data-custom-context-menu
      onContextMenu={handleContextMenu}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={clsx(
        'group flex h-7 items-center border-t border-border-dark px-1 text-text-muted hover:bg-bg-secondary',
        over && onDropTasks && 'bg-accent-primary/10 ring-1 ring-inset ring-accent-primary',
      )}
    >
      <button
        type="button"
        className="flex h-full min-w-0 flex-1 items-center gap-1.5 text-2xs font-semibold"
        onClick={handleToggle}
        disabled={searching}
        aria-expanded={!collapsed}
        aria-label={name}
      >
        <MdChevronRight className={clsx('size-4 shrink-0', !collapsed && 'rotate-90')} />
        {group ? (
          <span className="size-2.5 shrink-0 rounded-sm ring-1 ring-border-default" style={{ backgroundColor: group.color }} />
        ) : (
          <MdPushPin className="size-3 shrink-0" />
        )}
        <span className="truncate text-text-secondary">{name}</span>
        <span className="text-3xs tabular-nums">{count}</span>
        {collapsed && running && <CgSpinner className="ml-auto size-4 shrink-0 animate-spin text-text-primary" aria-label={t('taskState.IN_PROGRESS')} />}
      </button>
      {group && onCreateTask && (
        <Tooltip content={createLabel}>
          <button
            type="button"
            className="hidden rounded-md p-1 hover:bg-bg-tertiary hover:text-text-primary group-hover:flex group-has-[:focus-visible]:flex"
            onClick={handleCreateTask}
            aria-label={createLabel}
          >
            <HiPlus className="size-3.5" />
          </button>
        </Tooltip>
      )}
      {group && (
        <Menu>
          <MenuButton
            ref={menuRef}
            className="hidden rounded-md p-1 hover:bg-bg-tertiary hover:text-text-primary group-hover:flex group-has-[:focus-visible]:flex data-[open]:flex"
            aria-label={t('taskSidebar.groups.actions', { name })}
          >
            <FaEllipsisVertical className="size-3.5" />
          </MenuButton>
          <MenuItems
            anchor="bottom end"
            portal
            modal={false}
            className="z-[9999] min-w-36 rounded border border-border-default bg-bg-secondary-light p-1 shadow-lg focus:outline-none"
          >
            {actions.map(({ label, run, disabled }) => (
              <MenuItem
                key={label}
                as="button"
                disabled={disabled}
                onClick={run}
                className="block w-full rounded px-2 py-1 text-left text-2xs text-text-primary data-[focus]:bg-bg-tertiary data-[disabled]:opacity-50"
              >
                {label}
              </MenuItem>
            ))}
          </MenuItems>
        </Menu>
      )}
    </div>
  );
};
