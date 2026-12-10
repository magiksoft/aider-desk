import { act, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DefaultTaskState, TaskData } from '@common/types';

import { TasksProvider } from '../TasksContext';

import { render } from '@/__tests__/render';
import { createMockApi } from '@/__tests__/mocks/api';
import { useApi } from '@/contexts/ApiContext';
import { updateTaskState, useTaskStore } from '@/stores/taskStore';

vi.mock('@/contexts/ApiContext', () => ({
  useApi: vi.fn(),
}));

const makeTask = (id: string, overrides: Partial<TaskData> = {}): TaskData => ({
  id,
  baseDir: '/project',
  name: `Task ${id}`,
  state: DefaultTaskState.Done,
  updatedAt: '2026-01-01T00:00:00.000Z',
  aiderTotalCost: 0,
  agentTotalCost: 0,
  mainModel: 'claude',
  ...overrides,
});

describe('TasksProvider reconnect resync', () => {
  const mockApi = createMockApi();
  let reconnectCallback: (() => void) | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    reconnectCallback = undefined;
    vi.mocked(useApi).mockReturnValue(mockApi);
    vi.mocked(mockApi.addSocketReconnectListener).mockImplementation((cb) => {
      reconnectCallback = cb;
      return () => {};
    });
    vi.mocked(mockApi.loadTask).mockResolvedValue({
      messages: [],
      files: [],
      todoItems: [],
      question: null,
      queuedPrompts: [],
      workingMode: 'local',
    });
    useTaskStore.getState().unloadTasks(['idle-unchanged', 'idle-changed', 'running-task', 'unloaded-task']);
  });

  it('skips reloading unchanged idle tasks on reconnect while reloading changed and in-progress tasks', async () => {
    const unchangedTask = makeTask('idle-unchanged', { updatedAt: '2026-01-01T00:00:00.000Z' });
    const changedTask = makeTask('idle-changed', { updatedAt: '2026-01-01T00:00:00.000Z' });
    const runningTask = makeTask('running-task', { state: DefaultTaskState.InProgress, updatedAt: '2026-01-01T00:00:00.000Z' });
    const unloadedTask = makeTask('unloaded-task', { updatedAt: '2026-01-01T00:00:00.000Z' });

    updateTaskState('idle-unchanged', { loaded: true, loadedUpdatedAt: '2026-01-01T00:00:00.000Z' });
    updateTaskState('idle-changed', { loaded: true, loadedUpdatedAt: '2026-01-01T00:00:00.000Z' });
    updateTaskState('running-task', { loaded: true, loadedUpdatedAt: '2026-01-01T00:00:00.000Z' });

    vi.mocked(mockApi.getTasks).mockResolvedValue([unchangedTask, { ...changedTask, updatedAt: '2026-01-01T01:00:00.000Z' }, runningTask, unloadedTask]);

    render(
      <TasksProvider baseDir="/project" tasks={[unchangedTask, changedTask, runningTask, unloadedTask]} activeTaskId="idle-unchanged">
        <div />
      </TasksProvider>,
    );

    act(() => {
      reconnectCallback?.();
    });

    await waitFor(() => expect(mockApi.loadTask).toHaveBeenCalledTimes(2));
    expect(mockApi.loadTask).toHaveBeenCalledWith('/project', 'idle-changed');
    expect(mockApi.loadTask).toHaveBeenCalledWith('/project', 'running-task');
    expect(mockApi.loadTask).not.toHaveBeenCalledWith('/project', 'idle-unchanged');
    expect(mockApi.loadTask).not.toHaveBeenCalledWith('/project', 'unloaded-task');
  });
});
