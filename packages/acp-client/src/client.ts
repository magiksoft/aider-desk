import { spawn } from 'node:child_process';
import { Readable, Writable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';

import { client, ndJsonStream, PROTOCOL_VERSION, RequestError } from '@agentclientprotocol/sdk';

import { cancelled } from './tools.js';

import type {
  AgentCapabilities,
  ClientConnection,
  ContentBlock,
  LoadSessionResponse,
  McpServer,
  RequestPermissionRequest,
  RequestPermissionResponse,
  SessionConfigOption,
  SessionUpdate,
} from '@agentclientprotocol/sdk';

export type AcpLaunch = { command: string; args: string[]; loginHint?: string };

export class AcpClient {
  private connection: ClientConnection;
  private child;
  private sessionId?: string;
  private options: SessionConfigOption[] = [];
  private timer?: NodeJS.Timeout;
  private active = false;
  private failure?: Error;
  capabilities: AgentCapabilities = {};
  onUpdate?: (update: SessionUpdate) => void;
  onPermission?: (request: RequestPermissionRequest, signal: AbortSignal) => Promise<RequestPermissionResponse>;

  constructor(
    private launch: AcpLaunch,
    private cwd: string,
    private signal: AbortSignal,
  ) {
    signal.throwIfAborted();
    const child = spawn(launch.command, launch.args, { cwd, stdio: 'pipe', windowsHide: true });
    this.child = child;
    child.stderr.resume();
    const rpc = client({ name: 'AiderDesk' })
      .onNotification('session/update', ({ params }) => {
        if (this.active && params.sessionId === this.sessionId && !signal.aborted) {
          this.onUpdate?.(params.update);
        }
      })
      .onRequest('session/request_permission', async ({ params, signal: requestSignal }) => {
        if (!this.active || params.sessionId !== this.sessionId || !this.onPermission || signal.aborted) {
          return cancelled;
        }
        try {
          return await this.onPermission(params, AbortSignal.any([signal, requestSignal]));
        } catch {
          return cancelled;
        }
      });
    this.connection = rpc.connect(ndJsonStream(Writable.toWeb(child.stdin), Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>));
    const fail = (error: Error) => {
      this.failure = error;
      this.connection.close(error);
    };
    child.once('error', fail);
    child.stdin.on('error', fail);
    signal.addEventListener('abort', this.cancel, { once: true });
  }

  private cancel = () => {
    if (this.active && this.sessionId) {
      void this.connection.agent.notify('session/cancel', { sessionId: this.sessionId }).catch(() => {});
      this.timer = setTimeout(() => this.connection.close(this.signal.reason), 1500);
    } else {
      this.connection.close(this.signal.reason);
    }
  };

  async initialize() {
    this.timer = setTimeout(() => this.connection.close(new Error('ACP startup timed out')), 30000);
    const response = await this.connection.agent.request('initialize', {
      protocolVersion: PROTOCOL_VERSION,
      clientInfo: { name: 'aiderdesk', version: '0.1.0' },
      clientCapabilities: {},
    });
    if (response.protocolVersion !== PROTOCOL_VERSION) {
      throw new Error(`Unsupported ACP version ${response.protocolVersion}`);
    }
    this.capabilities = response.agentCapabilities ?? {};
  }

  async open(mcpServers: McpServer[] = [], resumeId?: string, system?: string) {
    const params = { cwd: this.cwd, mcpServers };
    if (resumeId) {
      const methods = [];
      if (this.capabilities.sessionCapabilities?.resume) {
        methods.push('session/resume' as const);
      }
      if (this.capabilities.loadSession) {
        methods.push('session/load' as const);
      }
      for (const method of methods) {
        try {
          // Replayed updates are ignored until prompt() marks the session active.
          const restored = await this.connection.agent.request<LoadSessionResponse | void>(method, { ...params, sessionId: resumeId });
          this.sessionId = resumeId;
          this.options = restored?.configOptions ?? [];
          return true;
        } catch (error) {
          if (!(error instanceof RequestError)) {
            throw error;
          }
          if (error.code === -32002) {
            break;
          }
          const retryLoad = method === 'session/resume' && this.capabilities.loadSession && error.code === -32603 && error.message.includes('session/load');
          if (error.code !== -32601 && !retryLoad) {
            throw error;
          }
        }
      }
    }
    const session = await this.connection.agent.request('session/new', {
      ...params,
      ...(system && this.capabilities.sessionCapabilities?.systemPrompt
        ? { systemPrompt: { mode: 'append', content: [{ type: 'text' as const, text: system }] } }
        : {}),
    });
    this.sessionId = session.sessionId;
    this.options = session.configOptions ?? [];
    return false;
  }

  private select(category: string) {
    const option = this.options.find((item) => item.category === category || item.id === category);
    if (option?.type !== 'select') {
      return;
    }
    return {
      id: option.id,
      current: option.currentValue,
      values: option.options.flatMap((entry) => ('options' in entry ? entry.options : [entry])).map((entry) => entry.value),
    };
  }

  get resumableId() {
    return this.capabilities.sessionCapabilities?.resume || this.capabilities.loadSession ? this.sessionId : undefined;
  }

  models() {
    return this.select('model')?.values ?? ['default'];
  }

  async configure(category: string, value: string) {
    const option = this.select(category);
    if (!option && category === 'model' && value === 'default') {
      return;
    }
    if (!this.sessionId || !option?.values.includes(value)) {
      throw new Error(`Unavailable ACP ${category}: ${value}. Refresh the model library or choose a supported setting.`);
    }
    if (option.current !== value) {
      const result = await this.connection.agent.request('session/set_config_option', { sessionId: this.sessionId, configId: option.id, value });
      this.options = result.configOptions;
      if (this.select(category)?.current !== value) {
        throw new Error(`ACP server did not select ${category}: ${value}`);
      }
    }
  }

  async prompt(prompt: ContentBlock[]) {
    if (!this.sessionId) {
      throw new Error('No active ACP session');
    }
    clearTimeout(this.timer);
    this.signal.throwIfAborted();
    this.active = true;
    try {
      const response = await this.connection.agent.request('session/prompt', { sessionId: this.sessionId, prompt });
      this.signal.throwIfAborted();
      return { ...response, sessionId: this.sessionId };
    } finally {
      this.active = false;
    }
  }

  error(error: unknown) {
    if (this.signal.aborted) {
      return this.signal.reason;
    }
    if (this.failure) {
      return this.failure;
    }
    if (error && typeof error === 'object' && 'code' in error && error.code === -32000 && this.launch.loginHint) {
      return new Error(this.launch.loginHint);
    }
    return error;
  }

  async close() {
    clearTimeout(this.timer);
    this.signal.removeEventListener('abort', this.cancel);
    if (this.sessionId && this.capabilities.sessionCapabilities?.close && !this.connection.signal.aborted) {
      await Promise.race([
        this.connection.agent.request('session/close', { sessionId: this.sessionId }).catch(() => {}),
        delay(1000, undefined, { ref: false }),
      ]);
    }
    this.connection.close();
    this.child.stdin.end();
    if (this.child.exitCode === null && !this.child.signalCode) {
      const child = this.child;
      const timer = setTimeout(() => child.kill('SIGKILL'), 1500);
      timer.unref();
      child.once('exit', () => clearTimeout(timer));
    }
  }
}
