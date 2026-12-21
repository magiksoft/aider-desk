import { MemoryEmbeddingProgressPhase, MemoryEmbeddingProvider, MemoryEntryType, SettingsData } from '@common/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MemoryManager } from '../memory-manager';

import type { Store } from '@/store';

const { connect, pipeline } = vi.hoisted(() => ({ connect: vi.fn(), pipeline: vi.fn() }));
vi.mock('@lancedb/lancedb', () => ({ connect }));
vi.mock('@huggingface/transformers', () => ({ pipeline }));
vi.mock('@/logger', () => ({ default: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/constants', () => ({ AIDER_DESK_CACHE_DIR: '/cache', AIDER_DESK_MEMORY_FILE: '/memory.db' }));

const row = { id: 'id', content: 'hello', type: MemoryEntryType.Task, projectid: 'scope', taskid: 'task', timestamp: 1, _distance: 0 };
const table = {
  query: vi.fn().mockReturnThis(),
  select: vi.fn().mockReturnThis(),
  where: vi.fn().mockReturnThis(),
  nearestTo: vi.fn().mockReturnThis(),
  limit: vi.fn().mockReturnThis(),
  toArray: vi.fn(),
  update: vi.fn(),
  add: vi.fn(),
  delete: vi.fn(),
};
const db = {
  tableNames: vi.fn(),
  openTable: vi.fn().mockResolvedValue(table),
  createTable: vi.fn().mockResolvedValue(table),
  dropTable: vi.fn(),
};
const embed = vi.fn().mockResolvedValue({ data: Float32Array.of(0, 1) });
let settings: SettingsData;
let manager: MemoryManager;
const changeSettings = (memory: Partial<SettingsData['memory']>) => {
  const previous = settings;
  settings = { ...settings, memory: { ...settings.memory, ...memory } };
  return manager.settingsChanged(previous, settings);
};
const store = () => manager.storeMemory('scope', 'task', MemoryEntryType.Task, 'hello');

beforeEach(() => {
  vi.clearAllMocks();
  db.tableNames.mockResolvedValue(['memories']);
  table.toArray.mockResolvedValue([row]);
  connect.mockResolvedValue(db);
  pipeline.mockResolvedValue(embed);
  settings = { memory: { enabled: true, model: 'original', provider: MemoryEmbeddingProvider.SentenceTransformers, maxDistance: 1 } } as SettingsData;
  manager = new MemoryManager({ getSettings: () => settings } as Store);
});

describe('lazy memory initialization', () => {
  it('does not initialize on status checks, disabled requests or enabling memory', async () => {
    expect(manager.isMemoryEnabled()).toBe(true);
    expect(manager.getProgress().phase).toBe(MemoryEmbeddingProgressPhase.Idle);
    await changeSettings({ enabled: false });
    expect(await store()).toBe('');
    expect(await manager.getAllMemories()).toEqual([]);
    expect(await manager.clearAllMemories()).toBe(false);
    await changeSettings({ enabled: true });
    expect(connect).not.toHaveBeenCalled();
    expect(pipeline).not.toHaveBeenCalled();
  });

  it('opens the database once for concurrent reads and deletes without loading the model', async () => {
    const [all, entry] = await Promise.all([manager.getAllMemories(), manager.getMemory('id')]);
    expect(all).toEqual([entry]);
    expect(entry?.content).toBe('hello');
    expect(await manager.deleteMemory('id')).toBe(true);
    expect(await manager.clearAllMemories()).toBe(true);
    expect(connect).toHaveBeenCalledTimes(1);
    expect(db.openTable).toHaveBeenCalledTimes(1);
    expect(pipeline).not.toHaveBeenCalled();
  });

  it('does not load the model for missing data, then shares first use across writes', async () => {
    db.tableNames.mockResolvedValue([]);
    expect(await manager.retrieveMemories('scope', 'query')).toEqual([]);
    await changeSettings({ model: 'new' });
    expect(pipeline).not.toHaveBeenCalled();
    const ids = await Promise.all([store(), store()]);
    expect(ids.every(Boolean)).toBe(true);
    expect(db.createTable).toHaveBeenCalledTimes(1);
    expect(table.add).toHaveBeenCalledTimes(1);
    expect(pipeline).toHaveBeenCalledExactlyOnceWith('feature-extraction', 'new', expect.anything());
    expect(manager.getProgress().phase).toBe(MemoryEmbeddingProgressPhase.Done);
  });

  it('shares model initialization across simultaneous search and update requests', async () => {
    const [results, updated] = await Promise.all([manager.retrieveMemories('scope', 'query'), manager.updateMemory('id', 'new')]);
    expect(results[0].content).toBe('hello');
    expect(updated).toBe(true);
    expect(table.nearestTo).toHaveBeenCalledWith([0, 1]);
    expect(pipeline).toHaveBeenCalledTimes(1);
  });

  it('retries failed initialization without losing access to stored entries', async () => {
    connect.mockRejectedValueOnce(new Error('database unavailable'));
    expect(await manager.getAllMemories()).toEqual([]);
    pipeline.mockRejectedValueOnce(new Error('offline'));
    expect(await manager.retrieveMemories('scope', 'query')).toEqual([]);
    expect(manager.getProgress()).toMatchObject({ phase: MemoryEmbeddingProgressPhase.Error, error: 'offline' });
    expect(await manager.getAllMemories()).toHaveLength(1);
    expect(await store()).toBeTruthy();
    expect(manager.getProgress().phase).toBe(MemoryEmbeddingProgressPhase.Done);
    expect(connect).toHaveBeenCalledTimes(2);
    expect(pipeline).toHaveBeenCalledTimes(2);
  });

  it('waits for a first write already in progress before migrating the table', async () => {
    db.tableNames.mockResolvedValue([]);
    const started = Promise.withResolvers<void>();
    const finish = Promise.withResolvers<void>();
    embed.mockImplementationOnce(async () => {
      started.resolve();
      await finish.promise;
      return { data: Float32Array.of(1, 0) };
    });
    const write = store();
    await started.promise;
    const migration = changeSettings({ model: 'new' });
    finish.resolve();
    await Promise.all([write, migration]);
    expect(pipeline.mock.calls.map((call) => call[1])).toEqual(['original', 'new']);
    expect(db.createTable).toHaveBeenCalledTimes(2);
    expect(table.update).toHaveBeenCalledWith({ where: "id = 'id'", values: { vector: [0, 1] } });
  });

  it('defers changes while disabled and retries failed migrations before vector search', async () => {
    await changeSettings({ enabled: false, model: 'new' });
    expect(connect).not.toHaveBeenCalled();
    pipeline.mockRejectedValueOnce(new Error('offline'));
    await changeSettings({ enabled: true });
    expect(manager.getProgress().phase).toBe(MemoryEmbeddingProgressPhase.Error);
    expect(await manager.getAllMemories()).toHaveLength(1);
    expect(db.createTable).not.toHaveBeenCalled();
    await manager.retrieveMemories('scope', 'query');
    expect(embed.mock.calls.map(([text]) => text)).toEqual(['hello', 'query']);
  });

  it('re-embeds existing rows before serving a search, without loading the previous model', async () => {
    const migration = changeSettings({ model: 'new' });
    await Promise.all([migration, manager.retrieveMemories('scope', 'query')]);
    expect(pipeline).toHaveBeenCalledExactlyOnceWith('feature-extraction', 'new', expect.anything());
    expect(embed.mock.calls.map(([text]) => text)).toEqual(['hello', 'query']);
    expect(manager.getProgress()).toMatchObject({ phase: MemoryEmbeddingProgressPhase.Done, done: 1, total: 1 });
  });
});
