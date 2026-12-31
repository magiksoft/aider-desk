import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { AcpClient } from './client.js';
import { AcpModel } from './model.js';
import { isRecord } from './tools.js';

import type {
  AgentFinishedEvent,
  AgentStartedEvent,
  ContextMessage,
  Extension,
  ExtensionContext,
  InterruptedEvent,
  ModelModalities,
  ProviderDefinition,
  ProviderProfile,
  TaskClosedEvent,
  TaskContext,
} from '@aiderdesk/extensions';
import type { ToolSet } from 'ai';
import type { AcpLaunch } from './client.js';
import type { AcpToolMapper } from './tools.js';

export * from './tools.js';
export { AcpClient, type AcpLaunch } from './client.js';
export { AcpModel } from './model.js';

export type AcpProviderOptions = {
  id: string;
  name: string;
  launch: () => AcpLaunch | Promise<AcpLaunch>;
  mapper?: AcpToolMapper;
  bridgeTools?: () => boolean;
  mode?: string;
};

type Checkpoint = { session: string; key: string; instructions: string; history: string };

type Run = {
  taskId: string;
  task?: TaskContext;
  cwd: string;
  mode: string;
  promptId?: string;
  history: string;
  controller: AbortController;
  checkpoint?: Checkpoint;
};

type ScopedProfile = ProviderProfile & { acpRun?: string };
const fingerprint = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const historyHash = (messages: ContextMessage[]) =>
  fingerprint(messages.filter((message) => message.role !== 'log').map(({ role, content }) => [role, content]));
const restore = (value: unknown, key: string, history: string) => {
  if (isRecord(value) && value.key === key && value.history === history && typeof value.session === 'string' && typeof value.instructions === 'string') {
    return { id: value.session, instructions: value.instructions };
  }
  return undefined;
};

export class AcpProviderExtension implements Extension {
  private catalogs = new Set<AbortController>();
  private runs = new Map<string, Run>();

  constructor(private options: AcpProviderOptions) {}

  private async save(task: TaskContext, checkpoint: Checkpoint) {
    await task.updateTask({ metadata: { ...task.data.metadata, [this.options.id + 'Session']: checkpoint } });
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
    const { id, name, mapper, mode } = this.options;
    return [
      {
        id,
        name,
        provider: { name: id },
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
          getProviderOptions: (_model, reasoning) =>
            reasoning && reasoning !== 'none' && reasoning !== 'provider-default'
              ? { acp: { effort: reasoning === 'minimal' ? 'low' : reasoning } }
              : undefined,
          isRetryable: () => false,
          createLlm: async (profile, model, _settings, _projectDir, tools, _system, _metadata, _tls, taskId, approve) => {
            const token = (profile as ScopedProfile).acpRun;
            const run = token && this.runs.get(token);
            if (!token || !run || run.taskId !== taskId) {
              throw new Error(`${name} requires an active agent task.`);
            }
            const launch = await this.options.launch();
            const bridge = this.options.bridgeTools?.() ?? false;
            const task = run.task;
            const key = fingerprint([run.taskId, run.cwd, id, profile.id, model.id, launch.command, launch.args, bridge, mode]);
            const previous = task?.data.metadata?.[id + 'Session'];
            return new AcpModel(id, model.id, {
              launch,
              mapper,
              mode,
              approve,
              cwd: run.cwd,
              signal: run.controller.signal,
              tools: bridge ? (tools as ToolSet) : undefined,
              resume: restore(previous, key, run.history),
              onSession: async (session, instructions) => {
                if (!task || !this.runs.has(token)) {
                  return;
                }
                // The user message is already persisted before the model runs, even if the turn is interrupted.
                const history = historyHash(await task.getContextMessages());
                run.checkpoint = { session, key, instructions, history };
                await this.save(task, run.checkpoint);
              },
              release: (failed) => {
                if (failed || !run.checkpoint) {
                  this.runs.delete(token);
                }
              },
            });
          },
        },
      },
    ];
  }

  async onAgentStarted(event: AgentStartedEvent, context: ExtensionContext): Promise<Partial<AgentStartedEvent> | void> {
    if (event.providerProfile.provider.name !== this.options.id) {
      return;
    }
    const task = context.getTaskContext();
    if (!task) {
      return;
    }
    const token = randomUUID();
    const providerProfile: ScopedProfile = { ...event.providerProfile, acpRun: token };
    this.runs.set(token, {
      taskId: task.data.id,
      task: event.mode === 'agent' && !event.agentProfile?.isSubagent ? task : undefined,
      cwd: task.getTaskDir(),
      mode: event.mode,
      promptId: event.promptContext?.id,
      history: historyHash(event.contextMessages),
      controller: new AbortController(),
    });
    return { providerProfile, modelCallSettings: { maxRetries: 0 } };
  }

  async onAgentFinished(event: AgentFinishedEvent, context: ExtensionContext) {
    const taskId = context.getTaskContext()?.data.id;
    const promptId = event.resultMessages.find((message) => message.promptContext?.id)?.promptContext?.id;
    const matches = [...this.runs].filter(
      ([, run]) =>
        run.taskId === taskId &&
        run.mode === event.mode &&
        (promptId && run.promptId ? promptId === run.promptId : run.history === historyHash(event.contextMessages)),
    );
    if (matches.length !== 1) {
      return;
    }
    const [token, run] = matches[0];
    this.runs.delete(token);
    if (run.task && run.checkpoint) {
      await this.save(run.task, { ...run.checkpoint, history: historyHash([...event.contextMessages, ...event.resultMessages]) });
    }
  }

  private abort(taskId?: string) {
    for (const [token, run] of this.runs) {
      if (taskId && run.taskId !== taskId) {
        continue;
      }
      this.runs.delete(token);
      run.controller.abort();
    }
  }

  async onInterrupted(event: InterruptedEvent, context: ExtensionContext) {
    const id = context.getTaskContext()?.data.id;
    if (id && !event.interruptId) {
      this.abort(id);
    }
  }

  async onTaskClosed(event: TaskClosedEvent) {
    this.abort(event.task.id);
  }
  async onUnload() {
    this.abort();
    for (const controller of this.catalogs) {
      controller.abort();
    }
  }
}
