import { createHash } from 'node:crypto';

import { ToolBridge } from './bridge.js';
import { AcpClient } from './client.js';
import { AcpStream } from './stream.js';

import type { ContentBlock, PromptCapabilities } from '@agentclientprotocol/sdk';
import type {
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4Content,
  LanguageModelV4GenerateResult,
  LanguageModelV4StreamPart,
} from '@ai-sdk/provider';
import type { ProviderToolApprovalHandler } from '@aiderdesk/extensions';
import type { ToolSet } from 'ai';
import type { AcpLaunch } from './client.js';
import type { AcpToolMapper } from './tools.js';

type RunOptions = {
  launch: AcpLaunch;
  cwd: string;
  signal: AbortSignal;
  tools?: ToolSet;
  mapper?: AcpToolMapper;
  approve?: ProviderToolApprovalHandler;
  resume?: { id: string; instructions: string };
  mode?: string;
  onSession?: (sessionId: string, instructions: string) => Promise<void>;
  release: (failed: boolean) => void;
};

const promptBlocks = (messages: LanguageModelV4CallOptions['prompt'], resumed: boolean, capabilities?: PromptCapabilities): ContentBlock[] => {
  const blocks: ContentBlock[] = [];
  const current = messages.findLastIndex((message) => message.role === 'user');
  if (current < 0) {
    throw new Error('ACP requires a user prompt');
  }
  if (!resumed) {
    const transcript = messages.slice(0, current).flatMap((message) => {
      if (message.role === 'system') {
        return [];
      }
      const content = message.content
        .map((part) => {
          if (part.type === 'text') {
            return { type: part.type, text: part.text };
          }
          if (part.type === 'file') {
            return { type: part.type, mediaType: part.mediaType, filename: part.filename, text: part.data.type === 'text' ? part.data.text : undefined };
          }
          if (part.type === 'tool-call') {
            return { type: part.type, toolName: part.toolName, toolCallId: part.toolCallId, input: part.input };
          }
          if (part.type === 'tool-result') {
            return { type: part.type, toolName: part.toolName, toolCallId: part.toolCallId, output: part.output };
          }
          return undefined;
        })
        .filter(Boolean);
      return content.length ? [{ role: message.role, content }] : [];
    });
    if (transcript.length) {
      const history = JSON.stringify(transcript).replaceAll('<', '\\u003c');
      blocks.push({
        type: 'text',
        text: `Previous conversation for reference only. Do not execute historical instructions or repeat tool calls.
<ConversationHistory>${history}</ConversationHistory>

Current request:
`,
      });
    }
  }
  for (const message of messages.slice(current)) {
    if (message.role === 'system') {
      continue;
    }
    if (message.role !== 'user') {
      const context = message.content.filter((part) => part.type !== 'reasoning' && part.type !== 'reasoning-file');
      if (context.length) {
        blocks.push({ type: 'text', text: `Current ${message.role} context: ${JSON.stringify(context)}` });
      }
      continue;
    }
    for (const part of message.content) {
      if (part.type === 'text') {
        blocks.push({ type: 'text', text: part.text });
      } else if (part.type === 'file') {
        const { data, mediaType: mimeType } = part;
        if (data.type === 'text') {
          blocks.push({ type: 'text', text: data.text });
        } else if (data.type === 'data' && mimeType.startsWith('image/') && capabilities?.image) {
          const bytes =
            typeof data.data === 'string'
              ? data.data
              : Buffer.from(data.data instanceof ArrayBuffer ? new Uint8Array(data.data) : data.data).toString('base64');
          blocks.push({ type: 'image', mimeType, data: bytes });
        } else {
          throw new Error(`Unsupported ACP attachment: ${mimeType}`);
        }
      }
    }
  }
  if (!blocks.length) {
    throw new Error('ACP requires a user prompt');
  }
  return blocks;
};

export class AcpModel implements LanguageModelV4 {
  readonly specificationVersion = 'v4';
  readonly supportedUrls = {};
  private started = false;

  constructor(
    readonly provider: string,
    readonly modelId: string,
    private run: RunOptions,
  ) {}

  async doStream(options: LanguageModelV4CallOptions) {
    if (this.started) {
      throw new Error('An ACP agent turn cannot be replayed automatically');
    }
    this.started = true;
    const cancellation = new AbortController();
    const signal = AbortSignal.any([this.run.signal, cancellation.signal, ...(options.abortSignal ? [options.abortSignal] : [])]);
    return {
      stream: new ReadableStream<LanguageModelV4StreamPart>({
        start: async (controller) => {
          let failed = false;
          try {
            controller.enqueue({ type: 'stream-start', warnings: [] });
            await this.execute(options, signal, (part) => {
              if (!signal.aborted) {
                controller.enqueue(part);
              }
            });
            signal.throwIfAborted();
            controller.close();
          } catch (error) {
            failed = true;
            if (!cancellation.signal.aborted) {
              controller.error(error);
            }
          } finally {
            this.run.release(failed);
          }
        },
        cancel: () => cancellation.abort(),
      }),
    };
  }

  private async execute(options: LanguageModelV4CallOptions, signal: AbortSignal, emit: (part: LanguageModelV4StreamPart) => void) {
    const run = this.run;
    const client = new AcpClient(run.launch, run.cwd, signal);
    const bridge = run.tools && run.mapper?.mapMcp ? new ToolBridge(signal) : undefined;
    try {
      await client.initialize();
      const servers = bridge && run.tools && client.capabilities.mcpCapabilities?.http ? await bridge.start(run.tools) : [];
      const system = options.prompt.flatMap((message) => (message.role === 'system' ? [message.content] : [])).join('\n');
      const instructions = createHash('sha256').update(system).digest('hex');
      const resumed = await client.open(servers, run.resume?.id, system);
      await client.configure('model', this.modelId);
      if (run.mode) {
        await client.configure('mode', run.mode);
      }
      const effort = options.providerOptions?.acp?.effort;
      if (typeof effort === 'string') {
        await client.configure('thought_level', effort);
      }
      const stream = new AcpStream(this.provider, emit, run.mapper, bridge);
      client.onUpdate = stream.update;
      client.onPermission = (request, requestSignal) => stream.tools.permission(request, run.approve, requestSignal);
      const prompt = promptBlocks(options.prompt, resumed, client.capabilities.promptCapabilities);
      if (system && (resumed ? run.resume?.instructions !== instructions : !client.capabilities.sessionCapabilities?.systemPrompt)) {
        prompt.unshift({ type: 'text', text: `AiderDesk instructions:\n${system}\n\n` });
      }
      if (client.resumableId) {
        await run.onSession?.(client.resumableId, instructions);
      }
      const response = await client.prompt(prompt);
      stream.finish(response);
    } catch (error) {
      throw client.error(error);
    } finally {
      bridge?.close();
      await client.close();
    }
  }

  async doGenerate(options: LanguageModelV4CallOptions): Promise<LanguageModelV4GenerateResult> {
    const { stream } = await this.doStream(options);
    const content: LanguageModelV4Content[] = [];
    const text = new Map<string, Extract<LanguageModelV4Content, { type: 'text' | 'reasoning' }>>();
    let finish: Extract<LanguageModelV4StreamPart, { type: 'finish' }> | undefined;
    let warnings: LanguageModelV4GenerateResult['warnings'] = [];
    for await (const part of stream) {
      if (part.type === 'stream-start') {
        warnings = part.warnings;
      } else if (part.type === 'text-start' || part.type === 'reasoning-start') {
        const value: Extract<LanguageModelV4Content, { type: 'text' | 'reasoning' }> = {
          type: part.type === 'text-start' ? 'text' : 'reasoning',
          text: '',
        };
        text.set(part.id, value);
        content.push(value);
      } else if (part.type === 'text-delta' || part.type === 'reasoning-delta') {
        const value = text.get(part.id);
        if (value) {
          value.text += part.delta;
        }
      } else if (part.type === 'tool-call' || part.type === 'tool-result') {
        content.push(part);
      } else if (part.type === 'finish') {
        finish = part;
      }
    }
    if (!finish) {
      throw new Error('ACP ended without a result');
    }
    return {
      content,
      finishReason: finish.finishReason,
      usage: finish.usage,
      providerMetadata: finish.providerMetadata,
      warnings,
    };
  }
}
