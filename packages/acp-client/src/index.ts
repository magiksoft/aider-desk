import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { AcpClient } from './client.js';
import { runAcpTurn } from './runner.js';
import { isRecord } from './tools.js';

import type {
  ContextMessage,
  ExecutionContext,
  ExecutionEngineDefinition,
  ExecutionRequest,
  ExecutionResult,
  Extension,
  ExtensionContext,
  ModelModalities,
  ProviderDefinition,
  TaskContext,
} from '@aiderdesk/extensions';
import type { AcpLaunch } from './client.js';
import type { AcpToolMapper } from './tools.js';

export * from './tools.js';
export { AcpClient, type AcpLaunch } from './client.js';
export { buildPromptBlocks, contextFilesHash, runAcpTurn, type AcpTurnOptions } from './runner.js';

export type AcpProviderOptions = {
  id: string;
  name: string;
  launch: () => AcpLaunch | Promise<AcpLaunch>;
  mapper?: AcpToolMapper;
  bridgeTools?: () => boolean;
  mode?: string;
  onFinished?: (context: ExtensionContext) => void | Promise<void>;
};

type Checkpoint = { session: string; key: string; instructions: string; contextFiles: string; history: string };

const fingerprint = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const historyHash = (messages: ContextMessage[]) =>
  fingerprint(messages.filter((message) => message.role !== 'log').map(({ role, content }) => [role, content]));
const restore = (value: unknown, key: string, history: string) => {
  if (
    isRecord(value) &&
    value.key === key &&
    value.history === history &&
    typeof value.session === 'string' &&
    typeof value.instructions === 'string' &&
    typeof value.contextFiles === 'string'
  ) {
    return { id: value.session, instructions: value.instructions, contextFiles: value.contextFiles };
  }
  return undefined;
};
const resolveModelId = (model: string | undefined, providerId: string): string => {
  if (!model) {
    return 'default';
  }
  const prefix = `${providerId}/`;
  return model.startsWith(prefix) ? model.slice(prefix.length) : model;
};

export class AcpProviderExtension implements Extension {
  private catalogs = new Set<AbortController>();
  private runs = new Set<AbortController>();

  constructor(private options: AcpProviderOptions) {}

  private async save(task: TaskContext, checkpoint: Checkpoint | undefined) {
    const metadata = { ...task.data.metadata };
    const metadataKey = this.options.id + 'Session';
    if (checkpoint) {
      metadata[metadataKey] = checkpoint;
    } else {
      delete metadata[metadataKey];
    }
    await task.updateTask({ metadata });
  }

  private async discover() {
    const controller = new AbortController();
    this.catalogs.add(controller);
    const cwd = await mkdtemp(join(tmpdir(), 'aiderdesk-acp-'));
    let client: AcpClient | undefined;
    try {
      client = new AcpClient(await this.options.launch(), cwd, controller.signal);
      await client.initialize();
      await client.open();
      const modalities = { input: client.capabilities.promptCapabilities?.image ? ['text', 'image'] : ['text'], output: ['text'] } as ModelModalities;
      return client.models().map((id) => ({ id, modalities }));
    } catch (error) {
      throw client?.error(error) ?? error;
    } finally {
      this.catalogs.delete(controller);
      await client?.close();
      await rm(cwd, { recursive: true, force: true });
    }
  }

  getProviders(): ProviderDefinition[] {
    const { id, name } = this.options;
    return [
      {
        id,
        name,
        provider: { name: id },
        executionEngine: id,
        strategy: {
          loadModels: async (profile) => {
            try {
              const models = await this.discover();
              if (!models.length) {
                throw new Error(`${name} returned no models`);
              }
              return {
                success: true,
                models: models.map((model) => ({ ...model, providerId: profile.id, supportsTools: true, inputCostPerToken: 0, outputCostPerToken: 0 })),
              };
            } catch (error) {
              return { success: false, models: [], error: error instanceof Error ? error.message : String(error) };
            }
          },
        },
      },
    ];
  }

  getExecutionEngines(): ExecutionEngineDefinition[] {
    return [{ id: this.options.id, name: this.options.name, execute: this.execute }];
  }

  private execute = async (request: ExecutionRequest, context: ExecutionContext): Promise<ExecutionResult> => {
    const { id, mapper, mode } = this.options;
    const controller = new AbortController();
    this.runs.add(controller);
    const signal = AbortSignal.any([request.signal, controller.signal]);
    const persistSession = request.mode === 'agent' && !request.agentProfile?.isSubagent;
    const task = context.task;
    const cwd = task.getTaskDir();
    const providerProfileId = request.providerProfile?.id ?? id;
    const modelId = resolveModelId(request.model, providerProfileId);
    let checkpoint: Checkpoint | undefined;
    let prePromptHistory: ContextMessage[] | undefined;
    let refused = false;
    let result: ExecutionResult | undefined;

    try {
      const launch = await this.options.launch();
      const bridgeTools = this.options.bridgeTools?.() ?? false;
      const key = fingerprint([task.data.id, cwd, id, providerProfileId, modelId, launch.command, launch.args, bridgeTools, mode]);
      const previous = persistSession ? task.data.metadata?.[id + 'Session'] : undefined;
      const resume = restore(previous, key, historyHash(request.contextMessages));

      result = await runAcpTurn(request, context, {
        providerId: id,
        modelId,
        launch,
        cwd,
        signal,
        mapper,
        mode,
        bridgeTools,
        resume,
        onSession: async (session, instructions, contextFiles) => {
          if (!persistSession || signal.aborted) {
            return;
          }
          prePromptHistory = await task.getContextMessages();
          checkpoint = { session, key, instructions, contextFiles, history: historyHash(prePromptHistory) };
          await this.save(task, checkpoint);
        },
        onRefusal: async () => {
          refused = true;
          checkpoint = undefined;
          if (persistSession) {
            await this.save(task, undefined);
          }
        },
      });
      if (persistSession && !refused && checkpoint && result.messages.length > 0) {
        await this.save(task, {
          ...checkpoint,
          history: historyHash([...(prePromptHistory ?? request.contextMessages), ...result.messages]),
        });
      }
      return result;
    } catch (error) {
      if (signal.aborted) {
        return { status: 'interrupted', messages: [] };
      }
      return {
        status: 'failed',
        messages: [],
        error: error instanceof Error ? error.message : String(error),
      };
    } finally {
      this.runs.delete(controller);
      try {
        await this.options.onFinished?.(context.extension);
      } catch {
        // Ignore post-run callback errors
      }
    }
  };

  async onUnload() {
    for (const controller of this.runs) {
      controller.abort();
    }
    this.runs.clear();
    for (const controller of this.catalogs) {
      controller.abort();
    }
  }
}
