import { createHash } from 'crypto';

import { POWER_TOOL_FILE_EDIT, POWER_TOOL_FILE_WRITE, POWER_TOOL_GROUP_NAME, SUBAGENTS_TOOL_GROUP_NAME, SUBAGENTS_TOOL_RUN_TASK } from '@common/tools';
import { TaskMessagesPageData, TaskStateData, ToolData, UserMessageData } from '@common/types';

export const DEFAULT_DEFERRED_TOOL_OUTPUT_THRESHOLD_BYTES = 16 * 1024;
export const DEFAULT_EXTERNALIZED_IMAGE_THRESHOLD_BYTES = 1024;
const MAX_CACHED_IMAGES = 256;
const DATA_IMAGE_URI_REGEX = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/s;
const EXTERNALIZED_IMAGE_PATH_REGEX = /\/api\/project\/tasks\/image\/([a-f0-9]{24})(?:\?|$)/;

const NON_DEFERRED_TOOLS = new Set([
  `${POWER_TOOL_GROUP_NAME}---${POWER_TOOL_FILE_WRITE}`,
  `${POWER_TOOL_GROUP_NAME}---${POWER_TOOL_FILE_EDIT}`,
  `${SUBAGENTS_TOOL_GROUP_NAME}---${SUBAGENTS_TOOL_RUN_TASK}`,
]);

export interface CachedTaskImage {
  id: string;
  mediaType: string;
  buffer: Buffer;
  dataUri: string;
}

export class TaskImageStore {
  private readonly cache = new Map<string, CachedTaskImage>();

  registerDataUri(dataUri: string): CachedTaskImage | null {
    const match = DATA_IMAGE_URI_REGEX.exec(dataUri);
    if (!match) {
      return null;
    }
    const [, mediaType, base64Payload] = match;
    const id = createHash('sha256').update(dataUri).digest('hex').slice(0, 24);
    const existing = this.cache.get(id);
    if (existing) {
      // Refresh LRU position
      this.cache.delete(id);
      this.cache.set(id, existing);
      return existing;
    }

    const entry: CachedTaskImage = {
      id,
      mediaType,
      buffer: Buffer.from(base64Payload, 'base64'),
      dataUri,
    };
    this.cache.set(id, entry);
    if (this.cache.size > MAX_CACHED_IMAGES) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) {
        this.cache.delete(oldestKey);
      }
    }
    return entry;
  }

  getById(imageId: string): CachedTaskImage | undefined {
    const entry = this.cache.get(imageId);
    if (entry) {
      this.cache.delete(imageId);
      this.cache.set(imageId, entry);
    }
    return entry;
  }

  buildImageUrl(imageId: string, projectDir: string, taskId: string): string {
    const params = new URLSearchParams({ projectDir, taskId });
    return `/api/project/tasks/image/${imageId}?${params.toString()}`;
  }

  extractImageId(value: string): string | null {
    const match = EXTERNALIZED_IMAGE_PATH_REGEX.exec(value);
    return match ? match[1] : null;
  }

  externalizeImagesInMessages(
    messages: TaskStateData['messages'],
    projectDir: string,
    taskId: string,
    thresholdBytes = DEFAULT_EXTERNALIZED_IMAGE_THRESHOLD_BYTES,
  ): TaskStateData['messages'] {
    return messages.map((message) => {
      if (!('type' in message) || message.type !== 'user' || !message.images?.length) {
        return message;
      }

      let changed = false;
      const updatedImages = message.images.map((image) => {
        if (image.length <= thresholdBytes || !image.startsWith('data:image/')) {
          return image;
        }
        const cached = this.registerDataUri(image);
        if (!cached) {
          return image;
        }
        changed = true;
        return this.buildImageUrl(cached.id, projectDir, taskId);
      });

      if (!changed) {
        return message;
      }

      return {
        ...(message as UserMessageData),
        images: updatedImages,
      };
    });
  }

  findInMessages(messages: TaskStateData['messages'], imageId: string): CachedTaskImage | undefined {
    for (const message of messages) {
      if (!('type' in message) || message.type !== 'user' || !message.images?.length) {
        continue;
      }
      for (const image of message.images) {
        if (!image.startsWith('data:image/')) {
          continue;
        }
        const candidateId = createHash('sha256').update(image).digest('hex').slice(0, 24);
        if (candidateId === imageId) {
          return this.registerDataUri(image) ?? undefined;
        }
      }
    }
    return undefined;
  }

  async resolveImageUrls(images: string[] | undefined, loadMessagesFallback: () => Promise<TaskStateData['messages']>): Promise<string[] | undefined> {
    if (!images?.length) {
      return images;
    }

    let loadedMessages: TaskStateData['messages'] | null = null;
    const resolved: string[] = [];

    for (const image of images) {
      const imageId = this.extractImageId(image);
      if (!imageId) {
        resolved.push(image);
        continue;
      }

      let cached = this.getById(imageId);
      if (!cached) {
        if (!loadedMessages) {
          loadedMessages = await loadMessagesFallback();
        }
        cached = this.findInMessages(loadedMessages, imageId);
      }

      resolved.push(cached ? cached.dataUri : image);
    }

    return resolved;
  }
}

const isToolLike = (message: TaskStateData['messages'][number]): message is ToolData => {
  return 'type' in message && message.type === 'tool';
};

const isResponseLike = (message: TaskStateData['messages'][number]): boolean => {
  return 'type' in message && message.type === 'response-completed';
};

/**
 * Slices a page of task messages ending at `beforeIndex` (exclusive) without
 * splitting a prompt-context group or a response + tool call run across pages.
 */
export const paginateTaskStateMessages = (messages: TaskStateData['messages'], limit?: number, beforeIndex?: number): TaskMessagesPageData => {
  const totalMessages = messages.length;
  const endIndex = beforeIndex !== undefined ? Math.max(0, Math.min(beforeIndex, totalMessages)) : totalMessages;

  if (limit === undefined || limit <= 0) {
    return {
      messages: beforeIndex !== undefined ? messages.slice(0, endIndex) : messages,
      totalMessages,
      hasMoreMessages: false,
      oldestLoadedIndex: 0,
    };
  }

  if (endIndex === 0) {
    return {
      messages: [],
      totalMessages,
      hasMoreMessages: false,
      oldestLoadedIndex: 0,
    };
  }

  let boundary = Math.max(0, endIndex - limit);

  const firstIndexByGroupId = new Map<string, number>();
  for (let index = 0; index < endIndex; index++) {
    const groupId = messages[index].promptContext?.group?.id;
    if (groupId && !firstIndexByGroupId.has(groupId)) {
      firstIndexByGroupId.set(groupId, index);
    }
  }

  let changed = true;
  while (changed) {
    changed = false;

    for (let index = boundary; index < endIndex; index++) {
      const groupId = messages[index].promptContext?.group?.id;
      const firstIndex = groupId ? firstIndexByGroupId.get(groupId) : undefined;
      if (firstIndex !== undefined && firstIndex < boundary) {
        boundary = firstIndex;
        changed = true;
      }
    }

    while (boundary > 0) {
      const current = messages[boundary];
      const previous = messages[boundary - 1];
      if (isToolLike(current) && (isToolLike(previous) || isResponseLike(previous))) {
        boundary--;
        changed = true;
      } else {
        break;
      }
    }
  }

  return {
    messages: messages.slice(boundary, endIndex),
    totalMessages,
    hasMoreMessages: boundary > 0,
    oldestLoadedIndex: boundary,
  };
};

const shouldDeferToolResponse = (message: ToolData, thresholdBytes: number): boolean => {
  if (!message.response || message.response.length <= thresholdBytes || message.finished === false) {
    return false;
  }

  const key = `${message.serverName}---${message.toolName}`;
  if (NON_DEFERRED_TOOLS.has(key)) {
    return false;
  }

  // Keep error / denied / truncated results inline so collapsed status badges stay accurate
  try {
    const parsed = JSON.parse(message.response);
    if (typeof parsed === 'string') {
      if (parsed.startsWith('Error:') || parsed.includes('denied by')) {
        return false;
      }
    } else if (parsed !== null && typeof parsed === 'object') {
      const record = parsed as Record<string, unknown>;
      if (
        record.isError === true ||
        'error' in record ||
        'denied' in record ||
        'deniedReason' in record ||
        'truncated' in record ||
        (typeof record.exitCode === 'number' && record.exitCode !== 0)
      ) {
        return false;
      }
    }
  } catch {
    // Non-JSON raw string: safe to defer if not an obvious error
    if (message.response.startsWith('Error:')) {
      return false;
    }
  }

  return true;
};

export const deferLargeToolOutputsInMessages = (
  messages: TaskStateData['messages'],
  thresholdBytes = DEFAULT_DEFERRED_TOOL_OUTPUT_THRESHOLD_BYTES,
): TaskStateData['messages'] => {
  return messages.map((message) => {
    if (!isToolLike(message) || !shouldDeferToolResponse(message, thresholdBytes)) {
      return message;
    }

    return {
      ...message,
      response: JSON.stringify({ __deferred: true }),
      responseDeferred: true,
      responseSize: message.response!.length,
    };
  });
};

export interface TaskLoadOptimizationOptions {
  projectDir: string;
  taskId: string;
  messageLimit?: number;
  beforeMessageIndex?: number;
  deferLargeToolOutputs?: boolean;
  externalizeImages?: boolean;
  imageStore?: TaskImageStore;
}

export const optimizeTaskMessagesPageForRest = (allMessages: TaskStateData['messages'], options: TaskLoadOptimizationOptions): TaskMessagesPageData => {
  const page = paginateTaskStateMessages(allMessages, options.messageLimit, options.beforeMessageIndex);
  let messages = page.messages;

  if (options.deferLargeToolOutputs) {
    messages = deferLargeToolOutputsInMessages(messages);
  }

  if (options.externalizeImages && options.imageStore) {
    messages = options.imageStore.externalizeImagesInMessages(messages, options.projectDir, options.taskId);
  }

  return {
    ...page,
    messages,
  };
};

export const optimizeTaskStateForRest = (state: TaskStateData, options: TaskLoadOptimizationOptions): TaskStateData => {
  const hasAnyOption =
    options.messageLimit !== undefined ||
    options.beforeMessageIndex !== undefined ||
    options.deferLargeToolOutputs === true ||
    options.externalizeImages === true;

  if (!hasAnyOption) {
    return state;
  }

  const page = optimizeTaskMessagesPageForRest(state.messages, options);
  return {
    ...state,
    messages: page.messages,
    totalMessages: page.totalMessages,
    hasMoreMessages: page.hasMoreMessages,
    oldestLoadedIndex: page.oldestLoadedIndex,
  };
};
