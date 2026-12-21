import * as fs from 'fs';
import * as path from 'path';

import { MemoryEmbeddingProgress, MemoryEmbeddingProgressPhase, MemoryEntry, MemoryEntryType, SettingsData } from '@common/types';
import { v4 as uuidv4 } from 'uuid';

import type { Connection, Table } from '@lancedb/lancedb';
import type { FeatureExtractionPipeline } from '@huggingface/transformers';

import { AIDER_DESK_CACHE_DIR, AIDER_DESK_MEMORY_FILE } from '@/constants';
import logger from '@/logger';
import { Store } from '@/store';
import { withLock } from '@/utils/mutex';

export class MemoryManager {
  private databasePromise: Promise<Connection | null> | null = null;
  private readonly operations = new Set<Promise<unknown>>();
  private migration: Promise<void> = Promise.resolve();
  private needsMigration = false;
  private table: Table | null = null;
  private embeddingPipelinePromise: Promise<FeatureExtractionPipeline | null> | null = null;
  private readonly tableName = 'memories';

  private embeddingProgress: MemoryEmbeddingProgress = {
    phase: MemoryEmbeddingProgressPhase.Idle,
    status: null,
    done: 0,
    total: 0,
    finished: true,
  };

  constructor(private readonly store: Store) {}

  /**
   * Checks if an error indicates a corrupted or incomplete model file.
   */
  private isCorruptedModelError(error: unknown): boolean {
    if (!(error instanceof Error)) {
      return false;
    }

    const errorMessage = error.message.toLowerCase();
    return (
      errorMessage.includes('protobuf parsing failed') ||
      errorMessage.includes('failed to load model') ||
      errorMessage.includes('invalid model') ||
      errorMessage.includes('corrupted') ||
      errorMessage.includes('unexpected end of file') ||
      errorMessage.includes('invalid file')
    );
  }

  /**
   * Deletes the cached model directory for a given model name.
   */
  private async deleteModelCache(modelName: string): Promise<void> {
    try {
      const modelCacheDir = path.join(AIDER_DESK_CACHE_DIR, ...modelName.split('/'));
      if (fs.existsSync(modelCacheDir)) {
        logger.info(`Deleting corrupted model cache at: ${modelCacheDir}`);
        await fs.promises.rm(modelCacheDir, { recursive: true, force: true });
        logger.info('Model cache deleted successfully');
      }
    } catch (error) {
      logger.error('Failed to delete model cache:', error);
    }
  }

  getProgress(): MemoryEmbeddingProgress {
    return this.embeddingProgress;
  }

  private async openDatabase(): Promise<Connection> {
    const lancedb = await import('@lancedb/lancedb');
    fs.mkdirSync(AIDER_DESK_MEMORY_FILE, { recursive: true });
    const db = await lancedb.connect(AIDER_DESK_MEMORY_FILE);
    if ((await db.tableNames()).includes(this.tableName)) {
      this.table = await db.openTable(this.tableName);
    }
    return db;
  }

  private async getDatabase(): Promise<Connection | null> {
    if (!this.isMemoryEnabled()) {
      return null;
    }

    this.databasePromise ??= this.openDatabase().catch((error) => {
      this.databasePromise = null;
      logger.error('Failed to initialize memory database:', error);
      return null;
    });
    return this.databasePromise;
  }

  private async withDatabase<T>(fallback: T, operation: (db: Connection) => Promise<T>): Promise<T> {
    const pending = this.migration.then(async () => {
      const db = await this.getDatabase();
      return db && this.isMemoryEnabled() ? operation(db) : fallback;
    });
    this.operations.add(pending);
    try {
      return await pending;
    } finally {
      this.operations.delete(pending);
    }
  }

  private withTable<T>(fallback: T, operation: (table: Table) => Promise<T>): Promise<T> {
    return this.withDatabase(fallback, async () => (this.table ? operation(this.table) : fallback));
  }

  private reportError(error: unknown): void {
    this.embeddingProgress = {
      ...this.embeddingProgress,
      phase: MemoryEmbeddingProgressPhase.Error,
      finished: true,
      error: error instanceof Error ? error.message : String(error),
    };
  }

  private async loadEmbeddingPipeline(modelName: string): Promise<FeatureExtractionPipeline> {
    this.embeddingProgress = { phase: MemoryEmbeddingProgressPhase.LoadingModel, status: null, done: 0, total: 0, finished: false };
    const { pipeline } = await import('@huggingface/transformers');
    const attemptLoad = async () => {
      return (await pipeline('feature-extraction', modelName, {
        cache_dir: AIDER_DESK_CACHE_DIR,
        progress_callback: (progress) => {
          if ('progress' in progress && typeof progress.progress === 'number') {
            this.embeddingProgress.status = `${progress.progress.toFixed(2)}%`;
          }
        },
      })) as FeatureExtractionPipeline;
    };

    try {
      return await attemptLoad();
    } catch (error) {
      if (!this.isCorruptedModelError(error)) {
        throw error;
      }
      logger.warn('Detected corrupted model cache, deleting and retrying...', error);
      await this.deleteModelCache(modelName);
      return attemptLoad();
    }
  }

  private getPipeline(model = this.store.getSettings().memory.model): Promise<FeatureExtractionPipeline | null> {
    if (this.needsMigration) {
      return Promise.resolve(null);
    }
    this.embeddingPipelinePromise ??= this.loadEmbeddingPipeline(model)
      .then((pipeline) => {
        this.embeddingProgress = { ...this.embeddingProgress, phase: MemoryEmbeddingProgressPhase.Done, finished: true };
        return pipeline;
      })
      .catch((error) => {
        this.embeddingPipelinePromise = null;
        this.reportError(error);
        logger.error('Failed to load local embedding model:', error);
        return null;
      });
    return this.embeddingPipelinePromise;
  }

  async settingsChanged(oldSettings: SettingsData, newSettings: SettingsData): Promise<void> {
    const previous = oldSettings.memory;
    const next = newSettings.memory;
    const modelChanged = previous.provider !== next.provider || previous.model !== next.model;
    if (!modelChanged && !(next.enabled && this.needsMigration)) {
      return;
    }

    this.scheduleMigration(next);
    await this.migration;
  }

  private retryPendingMigration(): void {
    if (this.needsMigration && this.isMemoryEnabled()) {
      this.scheduleMigration(this.store.getSettings().memory);
    }
  }

  private scheduleMigration(next: SettingsData['memory']): void {
    this.needsMigration = !next.enabled;
    // Finish in-flight operations before replacing the table. New requests wait for the migration.
    this.migration = Promise.allSettled([this.migration, ...this.operations])
      .then(async () => {
        this.embeddingPipelinePromise = null;
        this.embeddingProgress = { phase: MemoryEmbeddingProgressPhase.Idle, status: null, done: 0, total: 0, finished: true };
        const db = next.enabled ? await this.getDatabase() : null;
        this.needsMigration = !db;
        if (db) {
          await this.migrate(db, next.model);
        }
      })
      .catch((error) => {
        this.needsMigration = true;
        this.reportError(error);
        logger.error('Failed to re-embed memories:', error);
      });
  }

  private async migrate(db: Connection, model: string): Promise<void> {
    if (!this.table) {
      return;
    }
    const rows = await this.table.query().select(['id', 'content', 'type', 'timestamp', 'projectid', 'taskid']).toArray();
    if (!rows.length) {
      // Let the next write infer the new model's vector dimension.
      await db.dropTable(this.tableName);
      this.table = null;
      return;
    }
    const pipeline = await this.getPipeline(model);
    if (!pipeline) {
      this.needsMigration = true;
      return;
    }
    this.embeddingProgress = {
      phase: MemoryEmbeddingProgressPhase.ReEmbedding,
      status: this.embeddingProgress.status,
      done: 0,
      total: rows.length,
      finished: false,
    };

    const memories = rows.map((row) => ({
      id: row.id as string,
      content: row.content as string,
      type: row.type as string,
      timestamp: row.timestamp as number,
      projectid: row.projectid as string,
      taskid: row.taskid as string,
    }));

    const firstVector = await this.getEmbedding(pipeline, memories[0].content);
    const vectorDimension = firstVector.length;

    const placeholderVector = new Array(vectorDimension).fill(0);
    const memoriesWithPlaceholder = memories.map((m) => ({
      ...m,
      vector: placeholderVector,
    }));

    this.table = await db.createTable(this.tableName, memoriesWithPlaceholder, { mode: 'overwrite' });
    logger.info('Created new table with placeholder vectors', { count: memories.length, vectorDimension });

    await this.table.update({
      where: `id = '${memories[0].id}'`,
      values: { vector: firstVector },
    });
    this.embeddingProgress.done = 1;

    for (let i = 1; i < memories.length; i++) {
      const memory = memories[i];
      const vector = await this.getEmbedding(pipeline, memory.content);
      await this.table.update({ where: `id = '${memory.id}'`, values: { vector } });

      this.embeddingProgress.done = i + 1;

      if ((i + 1) % 50 === 0) {
        logger.info('Re-embedding memories progress', { done: i + 1, total: memories.length });
      }
    }

    this.embeddingProgress = {
      phase: MemoryEmbeddingProgressPhase.Done,
      status: this.embeddingProgress.status,
      done: memories.length,
      total: memories.length,
      finished: true,
    };

    logger.info('Re-embedding memories completed', { total: memories.length });
  }

  private async getEmbedding(pipeline: FeatureExtractionPipeline, text: string): Promise<number[]> {
    const result = await pipeline(text, { pooling: 'mean', normalize: true });
    return Array.from(result.data);
  }

  /**
   * Creates and stores a new memory for a specific scope (project directory or agent profile).
   */
  async storeMemory(scopeId: string, taskId: string, type: MemoryEntryType, content: string): Promise<string> {
    this.retryPendingMigration();
    return this.withDatabase<string>('', async (db) => {
      try {
        const pipeline = await this.getPipeline();
        if (!pipeline || !this.isMemoryEnabled()) {
          return '';
        }
        const embedding = await this.getEmbedding(pipeline, content);

        const id = uuidv4();
        const memoryWithVector = {
          id,
          type,
          content,
          taskid: taskId,
          projectid: scopeId,
          timestamp: Date.now(),
          vector: embedding,
        };

        await withLock('memory-table', async () => {
          if (!this.table) {
            this.table = await db.createTable(this.tableName, [memoryWithVector]);
          } else {
            await this.table.add([memoryWithVector]);
          }
        });

        logger.debug('Stored memory entry', {
          id: memoryWithVector.id,
          type: memoryWithVector.type,
          scopeId: memoryWithVector.projectid,
          taskId: memoryWithVector.taskid,
          content: memoryWithVector.content.substring(0, 100),
        });

        return id;
      } catch (error) {
        logger.error('Failed to store memory:', error);
        return '';
      }
    });
  }

  /**
   * Retrieves memories for a specific scope (project directory or agent profile) relevant to the user's query.
   * @param scopeId - The scope to filter by (project directory or `agent-profile:{id}`)
   * @param query - The user's search query
   * @param limit - Max number of memories to return (default 5)
   */
  async retrieveMemories(scopeId: string, query: string, limit: number = 5): Promise<MemoryEntry[]> {
    this.retryPendingMigration();
    return this.withTable<MemoryEntry[]>([], async (table) => {
      const maxDistance = this.store.getSettings().memory.maxDistance;

      logger.info('Retrieving memories', {
        scopeId,
        query,
        limit,
        maxDistance,
      });
      const pipeline = await this.getPipeline();
      if (!pipeline || !this.isMemoryEnabled()) {
        return [];
      }
      const queryVector = await this.getEmbedding(pipeline, query);

      // Perform Vector Search + SQL Filtering with distance information
      const results = await table
        .query()
        .nearestTo(queryVector) // Vector similarity search
        .where(`projectid = '${scopeId}'`) // SQL-like filtering for the memory scope
        .limit(limit)
        .select(['id', 'content', 'type', 'timestamp', 'projectid', 'taskid', '_distance'])
        .toArray();

      logger.info('Retrieved memories', {
        scopeId,
        query,
        limit,
        maxDistance,
        count: results.length,
        distances: results.map((result) => result._distance),
      });

      const filteredResults = results.filter((result) => (result._distance as number) <= maxDistance);

      // Map results back to MemoryEntry interface
      // Note: LanceDB returns rows, we cast them to our interface
      return filteredResults.map((result) => {
        return {
          id: result.id as string,
          content: result.content as string,
          type: result.type as MemoryEntryType,
          timestamp: result.timestamp as number,
          projectId: result.projectid as string,
          taskId: result.taskid as string,
        };
      });
    });
  }

  async getMemory(id: string): Promise<MemoryEntry | null> {
    return this.withTable<MemoryEntry | null>(null, async (table) => {
      try {
        const results = await table.query().where(`id = '${id}'`).select(['id', 'content', 'type', 'timestamp', 'projectid', 'taskid']).limit(1).toArray();

        if (results.length === 0) {
          return null;
        }

        const result = results[0];
        return {
          id: result.id as string,
          content: result.content as string,
          type: result.type as MemoryEntryType,
          timestamp: result.timestamp as number,
          projectId: result.projectid as string,
          taskId: result.taskid as string,
        };
      } catch (error) {
        logger.error('Failed to get memory:', error);
        return null;
      }
    });
  }

  async deleteMemory(id: string): Promise<boolean> {
    return this.withTable<boolean>(false, async (table) => {
      try {
        await table.delete(`id = '${id}'`);
        logger.debug(`Deleted memory entry: ${id}`);
        return true;
      } catch (error) {
        logger.error('Failed to delete memory:', error);
        return false;
      }
    });
  }

  async updateMemory(id: string, content: string): Promise<boolean> {
    this.retryPendingMigration();
    return this.withTable<boolean>(false, async (table) => {
      try {
        // Check if memory exists
        const results = await table.query().where(`id = '${id}'`).select(['id']).limit(1).toArray();

        if (results.length === 0) {
          logger.warn(`Memory not found for update: ${id}`);
          return false;
        }

        const pipeline = await this.getPipeline();
        if (!pipeline || !this.isMemoryEnabled()) {
          return false;
        }
        const vector = await this.getEmbedding(pipeline, content);

        await table.update({
          where: `id = '${id}'`,
          values: {
            content,
            vector,
          },
        });

        logger.debug(`Updated memory entry: ${id}`);
        return true;
      } catch (error) {
        logger.error('Failed to update memory:', error);
        return false;
      }
    });
  }

  async getAllMemories(): Promise<MemoryEntry[]> {
    return this.withTable<MemoryEntry[]>([], async (table) => {
      const results = await table.query().select(['id', 'content', 'type', 'timestamp', 'projectid', 'taskid']).toArray();

      // Map results back to MemoryEntry interface
      // Note: LanceDB returns rows, we cast them to our interface
      return results.map((result) => ({
        id: result.id as string,
        content: result.content as string,
        type: result.type as MemoryEntryType,
        timestamp: result.timestamp as number,
        projectId: result.projectid as string,
        taskId: result.taskid as string,
      }));
    });
  }

  async deleteMemoriesForScope(scopeId: string): Promise<number> {
    return this.withTable<number>(0, async (table) => {
      try {
        const results = await table.query().where(`projectid = '${scopeId}'`).select(['id']).toArray();
        const ids = results.map((r) => (r as { id: string }).id).filter(Boolean);
        await Promise.all(ids.map((id) => table.delete(`id = '${id}'`)));
        logger.info('Deleted memories for scope', { scopeId, count: ids.length });
        return ids.length;
      } catch (error) {
        logger.error('Failed to delete project memories:', error);
        return 0;
      }
    });
  }

  async clearAllMemories(): Promise<boolean> {
    return this.withDatabase<boolean>(false, async (db) => {
      try {
        await db.dropTable(this.tableName);
        this.table = null;
        logger.info('Cleared all memories');
        return true;
      } catch (error) {
        logger.error('Failed to clear memories:', error);
        return false;
      }
    });
  }

  isMemoryEnabled(): boolean {
    return this.store.getSettings().memory.enabled;
  }

  setMemoryEnabled(enabled: boolean): void {
    const settings = this.store.getSettings();
    const newSettings = {
      ...settings,
      memory: {
        ...settings.memory,
        enabled,
      },
    };
    this.store.saveSettings(newSettings);
    void this.settingsChanged(settings, newSettings);
  }
}
