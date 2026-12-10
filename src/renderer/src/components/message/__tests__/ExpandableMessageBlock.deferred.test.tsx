import { fireEvent, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToolMessage } from '@common/types';

import { ExpandableMessageBlock } from '../ExpandableMessageBlock';

import { render } from '@/__tests__/render';
import { createMockApi } from '@/__tests__/mocks/api';
import { useOptionalApi } from '@/contexts/ApiContext';
import { setMessages, useTaskStore } from '@/stores/taskStore';

vi.mock('@/contexts/ApiContext', () => ({
  useOptionalApi: vi.fn(),
}));

describe('ExpandableMessageBlock deferred tool output loading', () => {
  const mockApi = createMockApi();
  const loadToolOutput = vi.fn();

  const deferredTool: ToolMessage = {
    id: 'tool-1',
    type: 'tool',
    serverName: 'power',
    toolName: 'file_read',
    args: { filePath: 'src/big.ts' },
    content: JSON.stringify({ __deferred: true }),
    responseDeferred: true,
    responseSize: 50_000,
    baseDir: '/project',
    taskId: 'task-1',
    finished: true,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('requestIdleCallback', (cb: () => void) => {
      cb();
      return 1;
    });
    mockApi.loadToolOutput = loadToolOutput;
    vi.mocked(useOptionalApi).mockReturnValue(mockApi);
    useTaskStore.getState().unloadTask('task-1');
    setMessages('task-1', () => [deferredTool]);
  });

  it('fetches full tool output on demand when expanded and updates taskStore', async () => {
    loadToolOutput.mockResolvedValue('"full file contents"');

    const { getByRole } = render(
      <ExpandableMessageBlock title={<span>Read big.ts</span>} message={deferredTool} content={<div>Rendered body</div>} hideMessageBar={true} />,
    );

    expect(loadToolOutput).not.toHaveBeenCalled();

    fireEvent.click(getByRole('button'));

    await waitFor(() => expect(loadToolOutput).toHaveBeenCalledWith('/project', 'task-1', 'tool-1'));
    await waitFor(() => {
      const updated = useTaskStore.getState().taskMessagesMap.get('task-1')?.[0] as ToolMessage | undefined;
      expect(updated?.content).toBe('"full file contents"');
      expect(updated?.responseDeferred).toBe(false);
    });
  });
});
