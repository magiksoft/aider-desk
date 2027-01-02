import { randomUUID } from 'node:crypto';

import { ToolEvents } from './tools.js';

import type { PromptResponse, SessionUpdate } from '@agentclientprotocol/sdk';
import type {
  ContextAssistantMessage,
  ContextMessage,
  ContextToolMessage,
  ExecutionContext,
  JSONValue,
  PromptContext,
  ReasoningPart,
  TaskContext,
  TextPart,
  ToolCallPart,
  ToolResultOutput,
  UsageReportData,
} from '@aiderdesk/extensions';
import type { ToolBridge } from './bridge.js';
import type { AcpToolMapper, MappedTool } from './tools.js';

type AssistantPart = ReasoningPart | TextPart | ToolCallPart;

type ActiveAssistant = {
  id: string;
  parts: AssistantPart[];
  text: string;
  reasoning: string;
  uiFinished: boolean;
};

const splitToolName = (fullToolName: string): [string, string] => {
  const [rawServer, ...rest] = fullToolName.split('---');
  if (!rest.length) {
    return ['extensions', fullToolName];
  }
  const server = rawServer.startsWith('mcp__local__') ? rawServer.slice('mcp__local__'.length) : rawServer;
  return [server, rest.join('---')];
};

const toToolResultOutput = (result: JSONValue, isError: boolean): ToolResultOutput =>
  typeof result === 'string' ? { type: isError ? 'error-text' : 'text', value: result } : { type: isError ? 'error-json' : 'json', value: result };

export class AcpStream {
  readonly tools: ToolEvents;
  private queue = Promise.resolve();
  private streamError?: unknown;
  private messages: ContextMessage[] = [];
  private current?: ActiveAssistant;
  private hostToolIds = new Map<string, string>();
  private lastAssistant?: { message: ContextAssistantMessage; text: string; reasoning: string };
  private lastTool?: { id: string; serverName: string; toolName: string; input: Record<string, unknown>; response: string };

  constructor(
    provider: string,
    private modelLabel: string,
    private task: TaskContext,
    private publishMessage: ExecutionContext['publishMessage'],
    private promptContext: PromptContext,
    mapper?: AcpToolMapper,
    bridge?: ToolBridge,
  ) {
    this.tools = new ToolEvents(
      provider,
      {
        onStart: (toolCallId, tool) => this.enqueue(() => this.handleToolStart(toolCallId, tool)),
        onFinish: (toolCallId, tool, result, isError) => this.enqueue(() => this.handleToolFinish(toolCallId, tool, result, isError)),
      },
      mapper,
      bridge,
    );
  }

  private enqueue(work: () => Promise<void> | void) {
    this.queue = this.queue
      .then(() => work())
      .catch((error) => {
        this.streamError ??= error;
      });
  }

  private ensureCurrent(): ActiveAssistant {
    if (!this.current) {
      this.current = { id: randomUUID(), parts: [], text: '', reasoning: '', uiFinished: false };
    }
    return this.current;
  }

  private resolveHostToolId(wireToolCallId: string): string {
    let hostId = this.hostToolIds.get(wireToolCallId);
    if (!hostId) {
      hostId = randomUUID();
      this.hostToolIds.set(wireToolCallId, hostId);
    }
    return hostId;
  }

  private async finalizeUi(current: ActiveAssistant | undefined, usageReport?: UsageReportData) {
    if (!current || current.uiFinished) {
      return;
    }
    const text = current.text.trim();
    const reasoning = current.reasoning.trim();
    if (text || reasoning) {
      await this.task.addResponseMessage(
        {
          id: current.id,
          content: text,
          reasoning: reasoning || undefined,
          finished: true,
          usageReport,
          promptContext: this.promptContext,
        },
        true,
      );
    }
    current.uiFinished = true;
  }

  private async flushCurrent(usageReport?: UsageReportData): Promise<boolean> {
    const current = this.current;
    if (!current) {
      return false;
    }
    this.current = undefined;
    if (!current.parts.length) {
      return false;
    }
    await this.finalizeUi(current, usageReport);
    const message: ContextAssistantMessage = {
      id: current.id,
      role: 'assistant',
      content: current.parts,
      usageReport,
      promptContext: this.promptContext,
    };
    this.messages.push(message);
    this.lastAssistant = { message, text: current.text.trim(), reasoning: current.reasoning.trim() };
    await this.publishMessage(message);
    return true;
  }

  private async handleChunk(type: 'text' | 'reasoning', delta: string) {
    if (type === 'reasoning' && this.current?.text.trim()) {
      await this.flushCurrent();
    }
    const current = this.ensureCurrent();
    const last = current.parts.at(-1);
    if (last && last.type === type) {
      last.text += delta;
    } else {
      current.parts.push({ type, text: delta });
    }
    if (type === 'text') {
      current.text += delta;
      await this.task.addResponseMessage(
        {
          id: current.id,
          content: delta,
          finished: false,
          promptContext: this.promptContext,
        },
        false,
      );
    } else {
      current.reasoning += delta;
      await this.task.addResponseMessage(
        {
          id: current.id,
          content: '',
          reasoning: delta,
          finished: false,
          promptContext: this.promptContext,
        },
        false,
      );
    }
  }

  private async handleToolStart(wireToolCallId: string, tool: MappedTool) {
    await this.finalizeUi(this.current);
    const hostToolId = this.resolveHostToolId(wireToolCallId);
    const [serverName, toolName] = splitToolName(tool.toolName);
    this.task.addToolMessage(hostToolId, serverName, toolName, tool.input, undefined, undefined, this.promptContext, false, false);
  }

  private async handleToolFinish(wireToolCallId: string, tool: MappedTool, result: JSONValue, isError: boolean) {
    const current = this.current ?? { id: randomUUID(), parts: [], text: '', reasoning: '', uiFinished: true };
    this.current = undefined;
    await this.finalizeUi(current);
    const hostToolId = this.resolveHostToolId(wireToolCallId);
    this.hostToolIds.delete(wireToolCallId);
    current.parts.push({
      type: 'tool-call',
      toolCallId: hostToolId,
      toolName: tool.toolName,
      input: tool.input,
    });
    const assistantMessage: ContextAssistantMessage = {
      id: current.id,
      role: 'assistant',
      content: current.parts,
      promptContext: this.promptContext,
    };
    const toolMessage: ContextToolMessage = {
      id: hostToolId,
      role: 'tool',
      content: [
        {
          type: 'tool-result',
          toolCallId: hostToolId,
          toolName: tool.toolName,
          output: toToolResultOutput(result, isError),
        },
      ],
      promptContext: this.promptContext,
    };
    const [serverName, toolName] = splitToolName(tool.toolName);
    const response = JSON.stringify(result);
    this.task.addToolMessage(hostToolId, serverName, toolName, tool.input, response, undefined, this.promptContext, true, true);
    this.messages.push(assistantMessage, toolMessage);
    this.lastAssistant = { message: assistantMessage, text: current.text.trim(), reasoning: current.reasoning.trim() };
    this.lastTool = { id: hostToolId, serverName, toolName, input: tool.input, response };
    await this.publishMessage(assistantMessage);
    await this.publishMessage(toolMessage);
  }

  update = (update: SessionUpdate) => {
    if (update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update') {
      this.tools.update(update);
    } else if ((update.sessionUpdate === 'agent_message_chunk' || update.sessionUpdate === 'agent_thought_chunk') && update.content.type === 'text') {
      const type = update.sessionUpdate === 'agent_message_chunk' ? 'text' : 'reasoning';
      const delta = update.content.text;
      this.enqueue(() => this.handleChunk(type, delta));
    }
  };

  async finish(response?: PromptResponse, unfinishedToolReason?: string): Promise<ContextMessage[]> {
    this.tools.finish(unfinishedToolReason);
    const usage = response?.usage;
    const totalInput = usage ? usage.totalTokens - usage.outputTokens : undefined;
    const cacheReadTokens = usage?.cachedReadTokens ?? 0;
    const cacheWriteTokens = usage?.cachedWriteTokens ?? 0;
    const usageReport: UsageReportData | undefined = usage
      ? {
          model: this.modelLabel,
          sentTokens: Math.max(0, (totalInput ?? 0) - cacheReadTokens - cacheWriteTokens),
          receivedTokens: usage.outputTokens,
          messageCost: 0,
          ...(cacheReadTokens ? { cacheReadTokens } : {}),
          ...(cacheWriteTokens ? { cacheWriteTokens } : {}),
          agentTotalCost: this.task.data.agentTotalCost ?? 0,
        }
      : undefined;

    this.enqueue(async () => {
      const flushed = await this.flushCurrent(usageReport);
      if (!flushed && usageReport) {
        if (this.lastAssistant) {
          this.lastAssistant.message.usageReport = usageReport;
          if (this.lastAssistant.text || this.lastAssistant.reasoning) {
            await this.task.addResponseMessage(
              {
                id: this.lastAssistant.message.id,
                content: this.lastAssistant.text,
                reasoning: this.lastAssistant.reasoning || undefined,
                finished: true,
                usageReport,
                promptContext: this.promptContext,
              },
              true,
            );
          } else if (this.lastTool) {
            this.task.addToolMessage(
              this.lastTool.id,
              this.lastTool.serverName,
              this.lastTool.toolName,
              this.lastTool.input,
              this.lastTool.response,
              usageReport,
              this.promptContext,
              true,
              true,
            );
          }
        }
      }
    });

    await this.queue;
    if (this.streamError) {
      throw this.streamError;
    }
    return this.messages;
  }
}
