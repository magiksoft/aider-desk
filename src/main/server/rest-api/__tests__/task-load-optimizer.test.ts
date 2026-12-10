import express from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TaskStateData, ToolData, UserMessageData } from '@common/types';

import { ProjectApi } from '../project-api';
import { deferLargeToolOutputsInMessages, paginateTaskStateMessages, TaskImageStore } from '../task-load-optimizer';

import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import type { EventsHandler } from '@/events-handler';

const makeUser = (id: string, images?: string[]): UserMessageData => ({
  type: 'user',
  id,
  baseDir: '/project',
  taskId: 'task-1',
  content: `Prompt ${id}`,
  images,
});

const makeTool = (id: string, response: string, overrides: Partial<ToolData> = {}): ToolData => ({
  type: 'tool',
  id,
  baseDir: '/project',
  taskId: 'task-1',
  serverName: 'power',
  toolName: 'file_read',
  args: { filePath: 'src/app.ts' },
  response,
  finished: true,
  ...overrides,
});

describe('task-load-optimizer', () => {
  it('paginates messages without splitting prompt-context groups or response+tool runs', () => {
    const messages: TaskStateData['messages'] = [
      makeUser('u1'),
      {
        type: 'response-completed',
        messageId: 'r1',
        baseDir: '/project',
        taskId: 'task-1',
        content: 'Reading file',
        promptContext: { id: 'p1', group: { id: 'g1' } },
      },
      makeTool('t1', '"ok"', { promptContext: { id: 'p1', group: { id: 'g1' } } }),
      makeUser('u2'),
      {
        type: 'response-completed',
        messageId: 'r2',
        baseDir: '/project',
        taskId: 'task-1',
        content: 'Step 2',
      },
      makeTool('t2', '"ok"'),
    ];

    // Tail page of 1 lands on t2, walks back to include r2
    const page1 = paginateTaskStateMessages(messages, 1);
    expect(page1.oldestLoadedIndex).toBe(4);
    expect(page1.hasMoreMessages).toBe(true);
    expect(page1.totalMessages).toBe(6);
    expect(page1.messages).toHaveLength(2);

    // Next page of 2 before index 4 lands on t1 (group g1), walks back to include r1
    const page2 = paginateTaskStateMessages(messages, 2, page1.oldestLoadedIndex);
    expect(page2.oldestLoadedIndex).toBe(1);
    expect(page2.hasMoreMessages).toBe(true);
    expect(page2.messages).toHaveLength(3);

    // Final page loads u1
    const page3 = paginateTaskStateMessages(messages, 2, page2.oldestLoadedIndex);
    expect(page3.oldestLoadedIndex).toBe(0);
    expect(page3.hasMoreMessages).toBe(false);
    expect(page3.messages).toHaveLength(1);
  });

  it('defers large successful collapsible tool outputs while keeping errors and file_write inline', () => {
    const bigContent = JSON.stringify('x'.repeat(20_000));
    const bigError = JSON.stringify(`Error: ${'e'.repeat(20_000)}`);
    const smallContent = JSON.stringify('short');

    const messages: TaskStateData['messages'] = [
      makeTool('big-read', bigContent),
      makeTool('small-read', smallContent),
      makeTool('big-error', bigError),
      makeTool('big-write', bigContent, { toolName: 'file_write' }),
    ];

    const result = deferLargeToolOutputsInMessages(messages) as ToolData[];
    expect(result[0].responseDeferred).toBe(true);
    expect(result[0].responseSize).toBe(bigContent.length);
    expect(JSON.parse(result[0].response!)).toEqual({ __deferred: true });

    expect(result[1].responseDeferred).toBeUndefined();
    expect(result[1].response).toBe(smallContent);

    expect(result[2].responseDeferred).toBeUndefined();
    expect(result[2].response).toBe(bigError);

    expect(result[3].responseDeferred).toBeUndefined();
    expect(result[3].response).toBe(bigContent);
  });

  it('externalizes large base64 images to deterministic cacheable URLs and resolves them back', async () => {
    const store = new TaskImageStore();
    const rawBytes = Buffer.alloc(1500, 7);
    const dataUri = `data:image/png;base64,${rawBytes.toString('base64')}`;

    const messages = [makeUser('u1', [dataUri])];
    const externalized = store.externalizeImagesInMessages(messages, '/project', 'task-1');
    const url = (externalized[0] as UserMessageData).images![0];
    expect(url).toMatch(/^\/api\/project\/tasks\/image\/[a-f0-9]{24}\?/);

    const imageId = store.extractImageId(url)!;
    const cached = store.getById(imageId);
    expect(cached?.mediaType).toBe('image/png');
    expect(cached?.buffer.equals(rawBytes)).toBe(true);

    const resolved = await store.resolveImageUrls([url], async () => messages);
    expect(resolved).toEqual([dataUri]);
  });
});

describe('ProjectApi structural task loading endpoints', () => {
  let server: Server;
  let base: string;
  const loadTask = vi.fn();
  const getTaskMessagesData = vi.fn();
  const getTaskToolOutput = vi.fn();
  const redoUserPrompt = vi.fn();

  const rawPng = Buffer.alloc(1600, 42);
  const bigImageUri = `data:image/png;base64,${rawPng.toString('base64')}`;
  const bigToolOutput = JSON.stringify('line\n'.repeat(5000));

  const fullMessages: TaskStateData['messages'] = [makeUser('u1', [bigImageUri]), makeTool('t1', bigToolOutput), makeUser('u2')];

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    const router = express.Router();
    new ProjectApi({
      loadTask,
      getTaskMessagesData,
      getTaskToolOutput,
      redoUserPrompt,
    } as unknown as EventsHandler).registerRoutes(router);
    app.use('/api', router);
    server = await new Promise<Server>((resolve) => {
      const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  });

  beforeEach(() => {
    vi.clearAllMocks();
    loadTask.mockResolvedValue({
      messages: fullMessages,
      files: [],
      todoItems: [],
      question: null,
      queuedPrompts: [],
      workingMode: 'local',
    } satisfies TaskStateData);
    getTaskMessagesData.mockResolvedValue(fullMessages);
    getTaskToolOutput.mockImplementation(async (_dir: string, _taskId: string, toolCallId: string) => (toolCallId === 't1' ? bigToolOutput : null));
    redoUserPrompt.mockResolvedValue(undefined);
  });

  it('keeps POST /project/tasks/load backwards-compatible when optimization flags are omitted', async () => {
    const res = await fetch(`${base}/api/project/tasks/load`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectDir: '/project', id: 'task-1' }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as TaskStateData;
    expect(body.messages).toHaveLength(3);
    expect((body.messages[0] as UserMessageData).images).toEqual([bigImageUri]);
    expect((body.messages[1] as ToolData).response).toBe(bigToolOutput);
  });

  it('supports paginated load, older page fetch, deferred tool output fetch, and immutable image serving', async () => {
    // 1. Initial paginated load (latest 1 message)
    const initialRes = await fetch(`${base}/api/project/tasks/load`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectDir: '/project',
        id: 'task-1',
        messageLimit: 1,
        deferLargeToolOutputs: true,
        externalizeImages: true,
      }),
    });
    expect(initialRes.status).toBe(200);
    const initial = (await initialRes.json()) as TaskStateData;
    expect(initial.messages).toHaveLength(1);
    expect(initial.hasMoreMessages).toBe(true);
    expect(initial.oldestLoadedIndex).toBe(2);

    // 2. Load older page before index 2
    const olderRes = await fetch(`${base}/api/project/tasks/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectDir: '/project',
        id: 'task-1',
        beforeIndex: initial.oldestLoadedIndex,
        limit: 10,
        deferLargeToolOutputs: true,
        externalizeImages: true,
      }),
    });
    expect(olderRes.status).toBe(200);
    const older = await olderRes.json();
    expect(older.hasMoreMessages).toBe(false);
    expect(older.messages).toHaveLength(2);
    expect(older.messages[1].responseDeferred).toBe(true);

    const imageUrl: string = older.messages[0].images[0];
    expect(imageUrl).toMatch(/^\/api\/project\/tasks\/image\/[a-f0-9]{24}\?/);

    // 3. Fetch full deferred tool output on demand
    const toolRes = await fetch(`${base}/api/project/tasks/tool-output`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectDir: '/project', taskId: 'task-1', toolCallId: 't1' }),
    });
    expect(toolRes.status).toBe(200);
    expect(await toolRes.json()).toEqual({ response: bigToolOutput });

    // 4. Fetch binary image with immutable cache headers & 304 support
    const imgRes = await fetch(`${base}${imageUrl}`);
    expect(imgRes.status).toBe(200);
    expect(imgRes.headers.get('content-type')).toContain('image/png');
    expect(imgRes.headers.get('cache-control')).toBe('private, max-age=31536000, immutable');
    const etag = imgRes.headers.get('etag')!;
    expect(Buffer.from(await imgRes.arrayBuffer()).equals(rawPng)).toBe(true);

    const cachedImgRes = await fetch(`${base}${imageUrl}`, { headers: { 'If-None-Match': etag } });
    expect(cachedImgRes.status).toBe(304);

    // 5. Redo user prompt resolves externalized image URL back to original data URI
    const redoRes = await fetch(`${base}/api/project/redo-prompt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectDir: '/project',
        taskId: 'task-1',
        messageId: 'u1',
        mode: 'agent',
        updatedImages: [imageUrl],
      }),
    });
    expect(redoRes.status).toBe(200);
    expect(redoUserPrompt).toHaveBeenCalledWith('/project', 'task-1', 'u1', 'agent', undefined, [bigImageUri]);
  });
});
