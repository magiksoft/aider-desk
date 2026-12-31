import { ToolEvents } from './tools.js';

import type { LanguageModelV4StreamPart } from '@ai-sdk/provider';
import type { PromptResponse, SessionUpdate } from '@agentclientprotocol/sdk';
import type { AcpToolMapper } from './tools.js';
import type { ToolBridge } from './bridge.js';

export class AcpStream {
  private block?: { type: 'text' | 'reasoning'; id: string };
  private index = 0;
  readonly tools: ToolEvents;

  constructor(
    provider: string,
    private emit: (part: LanguageModelV4StreamPart) => void,
    mapper?: AcpToolMapper,
    bridge?: ToolBridge,
  ) {
    this.tools = new ToolEvents(provider, emit, mapper, bridge);
  }

  private endBlock() {
    if (this.block) {
      this.emit({ type: `${this.block.type}-end`, id: this.block.id });
      this.block = undefined;
    }
  }

  update = (update: SessionUpdate) => {
    if (update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update') {
      this.endBlock();
      this.tools.update(update);
    } else if ((update.sessionUpdate === 'agent_message_chunk' || update.sessionUpdate === 'agent_thought_chunk') && update.content.type === 'text') {
      const type = update.sessionUpdate === 'agent_message_chunk' ? 'text' : 'reasoning';
      if (this.block?.type !== type) {
        this.endBlock();
        this.block = { id: String(++this.index), type };
        this.emit({ type: `${type}-start`, id: this.block.id });
      }
      this.emit({ type: `${type}-delta`, id: this.block.id, delta: update.content.text });
    }
  };

  finish({ usage, stopReason }: PromptResponse) {
    this.endBlock();
    this.tools.finish();
    const unified = stopReason === 'end_turn' ? 'stop' : stopReason === 'refusal' ? 'content-filter' : stopReason === 'cancelled' ? 'interrupted' : 'length';
    const total = usage ? usage.totalTokens - usage.outputTokens : undefined;
    this.emit({
      type: 'finish',
      finishReason: { unified, raw: stopReason },
      usage: {
        inputTokens: {
          total,
          noCache: total === undefined ? undefined : Math.max(0, total - (usage?.cachedReadTokens ?? 0) - (usage?.cachedWriteTokens ?? 0)),
          cacheRead: usage?.cachedReadTokens ?? undefined,
          cacheWrite: usage?.cachedWriteTokens ?? undefined,
        },
        outputTokens: {
          total: usage?.outputTokens,
          reasoning: usage?.thoughtTokens ?? undefined,
          text: usage ? Math.max(0, usage.outputTokens - (usage.thoughtTokens ?? 0)) : undefined,
        },
      },
    });
  }
}
