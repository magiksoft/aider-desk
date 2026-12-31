import { DEFAULT_TASK_STATES, DefaultTaskState, TaskData, TaskGroup, TaskGroupSettings } from '@common/types';

import { getTaskDateGroup } from './date-utils';

export type TaskGroupRow = {
  type: 'group';
  id: string;
  group?: TaskGroup;
  count: number;
  running: boolean;
  collapsed: boolean;
};

export type VirtualTaskItem = TaskGroupRow | { type: 'header'; id: string; title: string } | { type: 'task'; id: string; task: TaskData; level: number };

export const moveTasksToGroup = (groups: TaskGroup[], taskIds: string[], groupId: string | null): TaskGroup[] => {
  const moving = new Set(taskIds);
  return groups.map((group) => {
    const remaining = group.taskIds.filter((id) => !moving.has(id));
    if (group.id === groupId) {
      return { ...group, taskIds: [...remaining, ...moving] };
    }
    return remaining.length === group.taskIds.length ? group : { ...group, taskIds: remaining };
  });
};

export const getTaskDir = (task: TaskData): string => task.worktree?.path ?? task.baseDir;

export const countAllSubtasks = (taskId: string, allTasks: TaskData[]): number =>
  allTasks.filter((t) => t.parentId === taskId).reduce((count, subtask) => count + 1 + countAllSubtasks(subtask.id, allTasks), 0);

const groupByParentId = (tasks: TaskData[]): Map<string, TaskData[]> => {
  const childrenByParentId = new Map<string, TaskData[]>();
  for (const task of tasks) {
    if (!task.parentId) {
      continue;
    }
    const children = childrenByParentId.get(task.parentId);
    if (children) {
      children.push(task);
    } else {
      childrenByParentId.set(task.parentId, [task]);
    }
  }
  return childrenByParentId;
};

// Returns a memoized resolver of the most recent updatedAt of a task including all its subtasks within allTasks
const createMostRecentUpdatedAtResolver = (allTasks: TaskData[]): ((task: TaskData) => string | undefined) => {
  const childrenByParentId = groupByParentId(allTasks);
  const cache = new Map<string, string | undefined>();
  const visiting = new Set<string>();

  const resolve = (task: TaskData): string | undefined => {
    if (cache.has(task.id)) {
      return cache.get(task.id);
    }
    if (visiting.has(task.id)) {
      return task.updatedAt || task.createdAt;
    }

    visiting.add(task.id);
    let mostRecent = task.updatedAt || task.createdAt;
    for (const subtask of childrenByParentId.get(task.id) ?? []) {
      const subtaskMostRecent = resolve(subtask);
      if (subtaskMostRecent && (!mostRecent || subtaskMostRecent > mostRecent)) {
        mostRecent = subtaskMostRecent;
      }
    }
    visiting.delete(task.id);

    cache.set(task.id, mostRecent);
    return mostRecent;
  };

  return resolve;
};

export const getSortedVisibleTasks = (
  tasks: TaskData[],
  selectedStates: Set<string>,
  showArchived: boolean = false,
  searchQuery: string = '',
  knownStates: ReadonlySet<string> = DEFAULT_TASK_STATES,
): TaskData[] => {
  const filteredTasks = tasks
    .filter((task) => {
      if (task.archived && !showArchived) {
        return false;
      }
      if (task.state && knownStates.has(task.state) && !selectedStates.has(task.state)) {
        return false;
      }
      return true;
    })
    .filter((task) => {
      if (!searchQuery.trim()) {
        return true;
      }
      const searchText = searchQuery.toLowerCase();
      return task.name.toLowerCase().includes(searchText) || task.id.toLowerCase().includes(searchText);
    });

  const tasksById = new Map<string, TaskData>();
  for (const task of tasks) {
    if (!tasksById.has(task.id)) {
      tasksById.set(task.id, task);
    }
  }

  const isAnyAncestorArchived = (task: TaskData): boolean => {
    const visited = new Set<string>();
    let current = task;
    while (current.parentId && !visited.has(current.parentId)) {
      visited.add(current.parentId);
      const parentTask = tasksById.get(current.parentId);
      if (!parentTask) {
        return false;
      }
      if (parentTask.archived) {
        return true;
      }
      current = parentTask;
    }
    return false;
  };

  const tasksWithValidParents = showArchived ? filteredTasks : filteredTasks.filter((task) => !isAnyAncestorArchived(task));

  const validTaskIds = new Set(tasksWithValidParents.map((t) => t.id));
  const topLevelTasks = tasksWithValidParents.filter((t) => !t.parentId || !validTaskIds.has(t.parentId));
  const subtasks = tasksWithValidParents.filter((t) => t.parentId && validTaskIds.has(t.parentId));
  const subtasksByParentId = groupByParentId(subtasks);
  const getMostRecentUpdatedAt = createMostRecentUpdatedAtResolver(filteredTasks);

  const sortFn = (a: TaskData, b: TaskData) => {
    // Pinned tasks come first
    if (a.pinned && !b.pinned) {
      return -1;
    }
    if (!a.pinned && b.pinned) {
      return 1;
    }
    // Then sort by most recent updatedAt (including subtasks, descending)
    const aMostRecent = getMostRecentUpdatedAt(a);
    const bMostRecent = getMostRecentUpdatedAt(b);
    if (aMostRecent && !bMostRecent) {
      return 1;
    } else if (!aMostRecent && bMostRecent) {
      return -1;
    } else if (!aMostRecent && !bMostRecent) {
      return 0;
    } else {
      return bMostRecent!.localeCompare(aMostRecent!);
    }
  };

  const sortedTopLevel = [...topLevelTasks].sort(sortFn);

  const addTaskWithChildren = (task: TaskData) => {
    result.push(task);
    const children = [...(subtasksByParentId.get(task.id) ?? [])].sort(sortFn);
    children.forEach(addTaskWithChildren);
  };

  const result: TaskData[] = [];
  sortedTopLevel.forEach(addTaskWithChildren);

  return result;
};

const partitionTaskGroups = (tasks: TaskData[], visibleRoots: TaskData[], groups: TaskGroup[]) => {
  const tasksById = new Map(tasks.map((task) => [task.id, task]));
  const createSection = (group?: TaskGroup) => ({ group, members: [] as TaskData[], running: false });
  const pinned = createSection();
  const ungrouped = createSection();
  const sectionByTask = new Map<string, ReturnType<typeof createSection>>();
  const custom = groups.map((group) => {
    const section = createSection(group);
    for (const id of group.taskIds) {
      sectionByTask.set(id, section);
    }
    return section;
  });

  // Search and filters can promote a subtask to a visible root. Its section still belongs to the original tree.
  const sectionFor = (task: TaskData) => {
    const seen = new Set<string>();
    let root = task;
    while (root.parentId && !seen.has(root.id)) {
      const parent = tasksById.get(root.parentId);
      if (!parent) {
        break;
      }
      seen.add(root.id);
      root = parent;
    }
    return root.pinned ? pinned : (sectionByTask.get(root.id) ?? ungrouped);
  };

  for (const task of visibleRoots) {
    sectionFor(task).members.push(task);
  }
  for (const task of tasks) {
    if (task.state === DefaultTaskState.InProgress && !task.archived) {
      sectionFor(task).running = true;
    }
  }
  return { sections: [pinned, ...custom], ungrouped: ungrouped.members };
};

export const flattenTasksForVirtualization = (
  tasks: TaskData[],
  expandedIds: Set<string>,
  selectedStates: Set<string>,
  showArchived: boolean = false,
  searchQuery: string = '',
  knownStates: ReadonlySet<string> = DEFAULT_TASK_STATES,
  settings?: TaskGroupSettings,
): VirtualTaskItem[] => {
  const sortedTasks = getSortedVisibleTasks(tasks, selectedStates, showArchived, searchQuery, knownStates);
  const sortedTaskIds = new Set(sortedTasks.map((task) => task.id));
  const topLevelTasks = sortedTasks.filter((task) => !task.parentId || !sortedTaskIds.has(task.parentId));
  const subtasksByParentId = groupByParentId(sortedTasks);
  const getMostRecentUpdatedAt = createMostRecentUpdatedAtResolver(sortedTasks);

  const result: VirtualTaskItem[] = [];

  const addTaskWithSubtasks = (task: TaskData, level: number) => {
    result.push({ type: 'task', id: task.id, task, level });

    if (expandedIds.has(task.id)) {
      subtasksByParentId.get(task.id)?.forEach((subtask) => addTaskWithSubtasks(subtask, level + 1));
    }
  };

  let ungrouped: TaskData[];
  if (settings?.groups.length) {
    const partition = partitionTaskGroups(tasks, topLevelTasks, settings.groups);
    const searching = !!searchQuery.trim();
    for (const { group, members, running } of partition.sections) {
      if (!members.length && (searching || !group)) {
        continue;
      }
      const collapsed = !searching && (group?.collapsed ?? settings.pinnedCollapsed);
      result.push({
        type: 'group',
        id: group ? `group-${group.id}` : 'pinned',
        group,
        collapsed,
        count: members.length,
        running,
      });
      if (!collapsed) {
        members.forEach((task) => addTaskWithSubtasks(task, 0));
      }
    }
    ungrouped = partition.ungrouped;
  } else {
    topLevelTasks.filter((task) => task.pinned).forEach((task) => addTaskWithSubtasks(task, 0));
    ungrouped = topLevelTasks.filter((task) => !task.pinned);
  }

  const groupedTasks = new Map<string, TaskData[]>();
  ungrouped.forEach((task) => {
    const mostRecent = getMostRecentUpdatedAt(task);
    const group = mostRecent ? getTaskDateGroup({ ...task, updatedAt: mostRecent }) : getTaskDateGroup(task);
    if (!groupedTasks.has(group)) {
      groupedTasks.set(group, []);
    }
    groupedTasks.get(group)!.push(task);
  });

  groupedTasks.forEach((groupTasks, dateGroup) => {
    result.push({ type: 'header', id: `date-${dateGroup}`, title: dateGroup });
    groupTasks.forEach((task) => addTaskWithSubtasks(task, 0));
  });

  return result;
};
