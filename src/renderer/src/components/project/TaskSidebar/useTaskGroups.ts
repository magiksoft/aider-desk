import { TaskGroup, TaskGroupSettings } from '@common/types';
import { arrayMove } from '@dnd-kit/sortable';
import { useCallback, useMemo, useState } from 'react';
import { v4 as uuidv4 } from 'uuid';

import { moveTasksToGroup } from '@/utils/task-utils';

export type GroupDialogState = { type: 'edit'; group: TaskGroup } | { type: 'create'; taskIds: string[] };

const emptySettings: TaskGroupSettings = { groups: [], pinnedCollapsed: false };

export const useTaskGroups = (settings = emptySettings, onChange?: (settings: TaskGroupSettings) => void) => {
  const [dialog, setDialog] = useState<GroupDialogState | null>(null);
  const { groups } = settings;
  const save = useCallback(
    (next: TaskGroup[]) => onChange?.({ groups: next, pinnedCollapsed: next.length > 0 && settings.pinnedCollapsed }),
    [onChange, settings.pinnedCollapsed],
  );
  const close = () => setDialog(null);
  const edit = (group: TaskGroup) => setDialog({ type: 'edit', group });
  const menu = useMemo(
    () => ({
      groups,
      create: (taskIds: string[]) => setDialog({ type: 'create', taskIds }),
      move: (taskIds: string[], groupId: string | null) => save(moveTasksToGroup(groups, taskIds, groupId)),
    }),
    [groups, save],
  );
  const create = () => menu.create([]);

  const saveDetails = (name: string, color: string) => {
    if (!dialog) {
      return;
    }
    if (dialog.type === 'edit') {
      save(groups.map((group) => (group.id === dialog.group.id ? { ...group, name, color } : group)));
    } else {
      const group = { id: uuidv4(), name, color, collapsed: false, taskIds: dialog.taskIds };
      save([...moveTasksToGroup(groups, dialog.taskIds, null), group]);
    }
    close();
  };

  const toggle = (group?: TaskGroup) => {
    if (!group) {
      onChange?.({ ...settings, pinnedCollapsed: !settings.pinnedCollapsed });
      return;
    }
    save(groups.map((item) => (item.id === group.id ? { ...item, collapsed: !item.collapsed } : item)));
  };

  const remove = (group: TaskGroup) => save(groups.filter((item) => item.id !== group.id));
  const reorder = (from: number, to: number) => save(arrayMove(groups, from, to));

  return { groups, dialog, close, create, edit, menu, saveDetails, toggle, remove, reorder };
};

export type TaskGroupControls = ReturnType<typeof useTaskGroups>;
export type TaskGroupMenu = TaskGroupControls['menu'];
