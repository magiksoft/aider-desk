import { v4 as uuidv4 } from 'uuid';
import { getLogActions } from '@common/log-actions';
import {
  LoadingMessage,
  LogData,
  LogMessage,
  Message,
  ResponseChunkData,
  ResponseCompletedData,
  TaskCreatedData,
  TaskData,
  TaskStateData,
  ToolData,
  UserMessageData,
} from '@common/types';

import type { ReadonlyEvent } from '@/api/readonly-browser-api';

const taskListEventTypes = new Set(['task-created', 'task-updated', 'task-started', 'task-completed', 'task-cancelled', 'task-deleted']);

const upsertMessage = (state: TaskStateData, id: string, message: TaskStateData['messages'][number]): TaskStateData => {
  const index = state.messages.findIndex((item) => ('id' in item ? item.id === id : 'messageId' in item && item.messageId === id));
  if (index === -1) {
    return { ...state, messages: [...state.messages, message] };
  }
  const messages = [...state.messages];
  messages[index] = message;
  return { ...state, messages };
};

const upsertTask = (tasks: TaskData[], task: TaskData): TaskData[] => {
  const index = tasks.findIndex((item) => item.id === task.id);
  if (index === -1) {
    return [task, ...tasks];
  }
  const updatedTasks = [...tasks];
  updatedTasks[index] = task;
  return updatedTasks;
};

export const isReadonlyTaskListEvent = (event: ReadonlyEvent): boolean => taskListEventTypes.has(event.type);

export const applyReadonlyTaskListEvent = (tasks: TaskData[], event: ReadonlyEvent): TaskData[] => {
  if (event.type === 'task-created') {
    const { task } = event.data as TaskCreatedData;
    return upsertTask(tasks, task);
  }
  if (event.type === 'task-updated' || event.type === 'task-started' || event.type === 'task-completed' || event.type === 'task-cancelled') {
    return upsertTask(tasks, event.data as TaskData);
  }
  if (event.type === 'task-deleted') {
    const task = event.data as TaskData;
    return tasks.filter((item) => item.id !== task.id);
  }
  return tasks;
};

export const applyReadonlyEvent = (state: TaskStateData, event: ReadonlyEvent, taskId: string): TaskStateData => {
  const eventData = event.data as { taskId?: string };
  if (eventData.taskId !== taskId) {
    return state;
  }

  if (event.type === 'user-message') {
    const message = event.data as UserMessageData;
    return upsertMessage(state, message.id, message);
  }
  if (event.type === 'tool') {
    const message = event.data as ToolData;
    const existing = state.messages.find((item): item is ToolData => 'type' in item && item.type === 'tool' && item.id === message.id);
    const merged: ToolData = existing
      ? {
          ...existing,
          ...message,
          args: message.args !== undefined ? message.args : existing.args,
          response: message.response !== undefined ? message.response : existing.response,
          usageReport: message.usageReport ?? existing.usageReport,
          promptContext: message.promptContext ?? existing.promptContext,
        }
      : message;
    return upsertMessage(state, message.id, merged);
  }
  if (event.type === 'response-completed') {
    const message = event.data as ResponseCompletedData;
    const existing = state.messages.find(
      (item): item is ResponseCompletedData => 'type' in item && item.type === 'response-completed' && item.messageId === message.messageId,
    );
    const merged: ResponseCompletedData =
      existing && (message.streamed || !message.content)
        ? {
            ...existing,
            ...message,
            content: message.content || existing.content,
            reasoning: message.reasoning ?? existing.reasoning,
            reflectedMessage: message.reflectedMessage ?? existing.reflectedMessage,
            promptContext: message.promptContext ?? existing.promptContext,
          }
        : message;
    return upsertMessage(state, message.messageId, merged);
  }
  if (event.type === 'response-chunk') {
    const chunk = event.data as ResponseChunkData;
    const existing = state.messages.find(
      (message): message is ResponseCompletedData => 'type' in message && message.type === 'response-completed' && message.messageId === chunk.messageId,
    );
    const message: ResponseCompletedData = {
      type: 'response-completed',
      messageId: chunk.messageId,
      baseDir: chunk.baseDir,
      taskId: chunk.taskId,
      content: `${existing?.content ?? ''}${chunk.chunk}`,
      reasoning: chunk.reasoning ? `${existing?.reasoning ?? ''}${chunk.reasoning}` : existing?.reasoning,
      reflectedMessage: chunk.reflectedMessage ?? existing?.reflectedMessage,
      promptContext: chunk.promptContext ?? existing?.promptContext,
    };
    return upsertMessage(state, chunk.messageId, message);
  }
  if (event.type === 'message-removed') {
    const data = event.data as { messageIds?: string[] };
    const ids = new Set(data.messageIds ?? []);
    return {
      ...state,
      messages: state.messages.filter((message) => !ids.has(('id' in message ? message.id : 'messageId' in message ? message.messageId : '') ?? '')),
    };
  }
  if (event.type === 'clear-task') {
    const data = event.data as { clearMessages?: boolean };
    return data.clearMessages ? { ...state, messages: [] } : state;
  }

  return state;
};

const isLogEvent = (event: ReadonlyEvent): boolean => event.type === 'log';

const isForTask = (event: ReadonlyEvent, taskId: string): boolean => {
  const eventData = event.data as { taskId?: string };
  return eventData.taskId === taskId;
};

export const applyReadonlyLogEvent = (messages: Message[], event: ReadonlyEvent, taskId: string, defaultLoadingText: string): Message[] => {
  if (!isLogEvent(event) || !isForTask(event, taskId)) {
    return messages;
  }

  const data = event.data as LogData;
  const { level, message: text, finished, promptContext, timestamp } = data;
  const actions = getLogActions(data);

  if (level === 'loading') {
    if (finished) {
      return messages.filter((msg) => msg.type !== 'loading');
    }
    const loadingMessage: LoadingMessage = {
      id: data.id ?? uuidv4(),
      type: 'loading',
      content: text || defaultLoadingText,
      promptContext,
      actions,
      timestamp,
    };
    const existingIndex = messages.findIndex((msg) => msg.type === 'loading');
    if (existingIndex !== -1) {
      const updated = [...messages];
      updated[existingIndex] = { ...loadingMessage, id: updated[existingIndex].id };
      return updated;
    }
    return [...messages, loadingMessage];
  }

  const logMessage: LogMessage = {
    id: data.id ?? uuidv4(),
    type: 'log',
    persistent: data.persistent,
    level,
    content: text ?? '',
    promptContext,
    actions,
    timestamp,
  };
  return [...messages.filter((msg) => msg.type !== 'loading' && msg.id !== logMessage.id), logMessage];
};
