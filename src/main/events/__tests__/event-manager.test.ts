import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BrowserWindow } from 'electron';
import { MessageRemovedData } from '@common/types';

import { EventManager } from '../event-manager';

import type { WindowManager } from '@/window-manager';

vi.mock('@/logger');

describe('EventManager - sendTaskMessageRemoved', () => {
  let eventManager: EventManager;
  let mockMainWindow: Partial<BrowserWindow>;
  let mockWindowManager: WindowManager;
  let mockWebContents: {
    send: ReturnType<typeof vi.fn>;
    isDestroyed: ReturnType<typeof vi.fn>;
    isCrashed: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    mockWebContents = {
      send: vi.fn(),
      isDestroyed: vi.fn(() => false),
      isCrashed: vi.fn(() => false),
    };

    mockMainWindow = {
      webContents: mockWebContents as any,
      isDestroyed: vi.fn(() => false),
    };

    // Create a mock WindowManager
    mockWindowManager = {
      getAllWindows: vi.fn(() => [mockMainWindow as BrowserWindow]),
      getMainWindow: vi.fn(() => mockMainWindow as BrowserWindow),
      addWindow: vi.fn(),
      removeWindow: vi.fn(),
      isMainWindow: vi.fn(() => true),
      getWindowCount: vi.fn(() => 1),
    } as any;

    eventManager = new EventManager(mockWindowManager);
  });

  it('should send message-removed event to main window', () => {
    const baseDir = '/test/project';
    const taskId = 'task-123';
    const messageIds = ['msg-456'];

    eventManager.sendTaskMessageRemoved(baseDir, taskId, messageIds);

    expect(mockWebContents.send).toHaveBeenCalledWith('message-removed', {
      baseDir,
      taskId,
      messageIds,
    } as MessageRemovedData);
  });

  it('should not send to destroyed window', () => {
    mockMainWindow.isDestroyed = vi.fn(() => true);

    eventManager.sendTaskMessageRemoved('/test/project', 'task-123', ['msg-456']);

    expect(mockWebContents.send).not.toHaveBeenCalled();
  });

  it('should handle no windows', () => {
    const emptyWindowManager = {
      getAllWindows: vi.fn(() => []),
      getMainWindow: vi.fn(() => null),
      addWindow: vi.fn(),
      removeWindow: vi.fn(),
      isMainWindow: vi.fn(() => false),
      getWindowCount: vi.fn(() => 0),
    } as any;

    const noWindowEventManager = new EventManager(emptyWindowManager);

    noWindowEventManager.sendTaskMessageRemoved('/test/project', 'task-123', ['msg-456']);

    // Should not throw
    expect(true).toBe(true);
  });
});

describe('EventManager log identity', () => {
  it.each([undefined, 'persisted-log'])('generates a backend ID only when missing (%s)', (id) => {
    const send = vi.fn();
    const windowManager = {
      getAllWindows: () => [{ isDestroyed: () => false, webContents: { isDestroyed: () => false, isCrashed: () => false, send } }],
    } as unknown as WindowManager;
    const manager = new EventManager(windowManager);
    const input = { id, baseDir: '/project', taskId: 'task', level: 'info' as const, message: 'Log' };
    manager.sendLog(input);
    expect(send).toHaveBeenCalledWith('log', { ...input, id: id ?? expect.any(String) });
  });
});

describe('EventManager remote response streaming optimizations', () => {
  it('coalesces remote response-chunk events and flushes them before response-completed while omitting streamed body on Socket.IO', () => {
    vi.useFakeTimers();
    try {
      const send = vi.fn();
      const windowManager = {
        getAllWindows: () => [{ isDestroyed: () => false, webContents: { isDestroyed: () => false, isCrashed: () => false, send } }],
      } as unknown as WindowManager;
      const manager = new EventManager(windowManager);
      const socket = { id: 'sock-1', emit: vi.fn() };
      const sseListener = vi.fn();

      manager.subscribe(socket as any, { eventTypes: ['response-chunk', 'response-completed'] });
      manager.subscribeSSE('sse-1', sseListener);

      manager.sendResponseChunk({ messageId: 'm1', baseDir: '/p', taskId: 't1', chunk: 'Hello ' });
      manager.sendResponseChunk({ messageId: 'm1', baseDir: '/p', taskId: 't1', chunk: 'world', reasoning: 'think' });

      // Electron IPC and SSE receive immediately; Socket.IO is coalesced
      expect(send).toHaveBeenCalledTimes(2);
      expect(sseListener).toHaveBeenCalledTimes(2);
      expect(socket.emit).not.toHaveBeenCalled();

      // Completing flushes coalesced chunk FIRST, then sends slim response-completed to Socket.IO
      const completed = {
        type: 'response-completed' as const,
        messageId: 'm1',
        baseDir: '/p',
        taskId: 't1',
        content: 'Hello world',
        reasoning: 'think',
        diff: '+diff',
      };
      manager.sendResponseCompleted(completed, true);

      expect(socket.emit).toHaveBeenCalledTimes(2);
      expect(socket.emit).toHaveBeenNthCalledWith(1, 'event', {
        type: 'response-chunk',
        data: { messageId: 'm1', baseDir: '/p', taskId: 't1', chunk: 'Hello world', reasoning: 'think' },
      });
      expect(socket.emit).toHaveBeenNthCalledWith(2, 'event', {
        type: 'response-completed',
        data: {
          type: 'response-completed',
          messageId: 'm1',
          baseDir: '/p',
          taskId: 't1',
          content: '',
          streamed: true,
        },
      });

      // Electron IPC and SSE still receive full content/diff
      expect(send).toHaveBeenLastCalledWith('response-completed', completed);
      expect(sseListener).toHaveBeenLastCalledWith({ type: 'response-completed', data: completed });
    } finally {
      vi.useRealTimers();
    }
  });
});
