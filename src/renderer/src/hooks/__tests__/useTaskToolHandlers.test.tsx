import { act, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isToolMessage } from '@common/types';

import { useTaskToolHandlers } from '../useTaskToolHandlers';

import type { ToolData, ToolInputChunkData, ToolMessage, UsageReportData } from '@common/types';

import { render } from '@/__tests__/render';
import { createMockApi } from '@/__tests__/mocks/api';
import { useApi } from '@/contexts/ApiContext';
import { setMessages, useTaskStore } from '@/stores/taskStore';

vi.mock('@/contexts/ApiContext', () => ({
  useApi: vi.fn(),
}));

const TestComponent = () => {
  useTaskToolHandlers('/project', 'task-1');
  return null;
};

describe('useTaskToolHandlers streaming optimizations', () => {
  const mockApi = createMockApi();
  let toolHandler: ((data: ToolData) => void) | undefined;
  let toolInputHandler: ((data: ToolInputChunkData) => void) | undefined;

  const getToolMessage = (): ToolMessage | undefined => {
    const message = useTaskStore.getState().taskMessagesMap.get('task-1')?.[0];
    return message && isToolMessage(message) ? message : undefined;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    toolHandler = undefined;
    toolInputHandler = undefined;
    vi.mocked(useApi).mockReturnValue(mockApi);
    vi.mocked(mockApi.addToolListener).mockImplementation((_baseDir, _taskId, handler) => {
      toolHandler = handler;
      return () => {};
    });
    vi.mocked(mockApi.addToolInputChunkListener).mockImplementation((_baseDir, _taskId, handler) => {
      toolInputHandler = handler;
      return () => {};
    });
    useTaskStore.getState().unloadTask('task-1');
    setMessages('task-1', () => []);
  });

  it('applies incremental argsDelta chunks across streaming tool input events', async () => {
    render(<TestComponent />);

    act(() => {
      toolInputHandler?.({
        baseDir: '/project',
        taskId: 'task-1',
        toolCallId: 'tc-1',
        serverName: 'power',
        toolName: 'file_write',
        partialArgs: {},
        isComplete: false,
      });
      toolInputHandler?.({
        baseDir: '/project',
        taskId: 'task-1',
        toolCallId: 'tc-1',
        serverName: 'power',
        toolName: 'file_write',
        argsDelta: { set: { filePath: 'a.ts', content: 'line1\n' } },
        isComplete: false,
      });
      toolInputHandler?.({
        baseDir: '/project',
        taskId: 'task-1',
        toolCallId: 'tc-1',
        serverName: 'power',
        toolName: 'file_write',
        argsDelta: { append: { content: 'line2\n' } },
        isComplete: true,
      });
    });

    await waitFor(() => expect(getToolMessage()?.isStreaming).toBe(false));
    expect(getToolMessage()?.args).toEqual({ filePath: 'a.ts', content: 'line1\nline2\n' });
  });

  it('preserves existing args and content when subsequent tool updates omit unchanged fields', async () => {
    render(<TestComponent />);

    act(() => {
      toolHandler?.({
        type: 'tool',
        baseDir: '/project',
        taskId: 'task-1',
        id: 'tc-2',
        serverName: 'power',
        toolName: 'file_read',
        args: { filePath: 'src/index.ts' },
      });
    });
    await waitFor(() => expect(getToolMessage()?.args).toEqual({ filePath: 'src/index.ts' }));

    act(() => {
      toolHandler?.({
        type: 'tool',
        baseDir: '/project',
        taskId: 'task-1',
        id: 'tc-2',
        serverName: 'power',
        toolName: 'file_read',
        response: '"file contents"',
        finished: true,
      });
    });
    await waitFor(() => expect(getToolMessage()?.content).toBe('"file contents"'));
    expect(getToolMessage()?.args).toEqual({ filePath: 'src/index.ts' });

    const usageReport: UsageReportData = { model: 'm', sentTokens: 1, receivedTokens: 2, messageCost: 0.01 };
    act(() => {
      toolHandler?.({
        type: 'tool',
        baseDir: '/project',
        taskId: 'task-1',
        id: 'tc-2',
        serverName: 'power',
        toolName: 'file_read',
        usageReport,
        finished: true,
      });
    });
    await waitFor(() => expect(getToolMessage()?.usageReport).toEqual(usageReport));
    expect(getToolMessage()?.args).toEqual({ filePath: 'src/index.ts' });
    expect(getToolMessage()?.content).toBe('"file contents"');
  });
});
