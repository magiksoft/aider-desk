import { fileURLToPath } from 'node:url';

import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { AcpProviderExtension, contextFilesHash, runAcpTurn } from '../src/index';
import { antigravityTools } from '../../extensions/extensions/antigravity-acp/tools';

import type {
  AutonomyMode,
  ContextAssistantMessage,
  ContextFile,
  ContextMessage,
  ContextToolMessage,
  ExecutionContext,
  ExecutionRequest,
  ExtensionContext,
  ProviderProfile,
  ProviderToolApprovalHandler,
  ResponseMessage,
  SettingsData,
  TaskContext,
  ToolsetToolEntry,
} from '@aiderdesk/extensions';

const launch = { command: process.execPath, args: [fileURLToPath(new URL('./agent.mjs', import.meta.url))] };
const profile = { id: 'agent', provider: { name: 'test' } } as ProviderProfile;
const settings = {} as SettingsData;

const createHarness = ({
  id = 'task',
  metadata = { other: 'preserved' } as Record<string, unknown>,
  storedMessages = [] as ContextMessage[],
  approve = vi.fn<ProviderToolApprovalHandler>(async () => [true]),
  tools = {} as Record<string, ToolsetToolEntry>,
} = {}) => {
  const data = { id, metadata, agentTotalCost: 0 };
  const responseMessages: Array<{ message: ResponseMessage; saveToDb?: boolean }> = [];
  const toolMessages: unknown[][] = [];
  const published: ContextMessage[] = [];
  const messages = [...storedMessages];
  const getTools = vi.fn(async () => tools);
  const task = {
    data,
    getTaskDir: () => process.cwd(),
    getContextMessages: async () => [...messages],
    updateTask: async (changes: Partial<typeof data>) => Object.assign(data, changes),
    addResponseMessage: vi.fn(async (message: ResponseMessage, saveToDb?: boolean) => {
      responseMessages.push({ message, saveToDb });
    }),
    addToolMessage: vi.fn((...args: unknown[]) => {
      toolMessages.push(args);
    }),
  } as unknown as TaskContext;
  const extension = { getTaskContext: () => task } as unknown as ExtensionContext;
  // Mirror src/main/agent/agent.ts runExtensionEngine deduplication against all stored message IDs.
  const publishMessage = vi.fn(async (message: ContextMessage) => {
    if (messages.some((existing) => existing.id === message.id)) {
      return;
    }
    published.push(message);
    messages.push(message);
  });
  const executionContext: ExecutionContext = {
    extension,
    task,
    publishMessage,
    requestApproval: approve,
    getTools,
  };
  return { data, task, messages, responseMessages, toolMessages, published, approve, getTools, executionContext };
};

const createRequest = (overrides: Partial<ExecutionRequest> = {}): ExecutionRequest => ({
  id: 'run-1',
  mode: 'agent',
  prompt: 'hello',
  promptContext: { id: 'run-1' },
  providerProfile: profile,
  model: 'second',
  contextMessages: [],
  contextFiles: [],
  activatedSkills: [],
  autonomyMode: 'default' as AutonomyMode,
  signal: new AbortController().signal,
  ...overrides,
});

const extractText = (messages: ContextMessage[]) =>
  messages
    .filter((message): message is ContextAssistantMessage => message.role === 'assistant')
    .flatMap((message) => (Array.isArray(message.content) ? message.content : [{ type: 'text' as const, text: message.content }]))
    .filter((part) => part.type === 'text')
    .map((part) => part.text)
    .join('');

const extractReasoning = (messages: ContextMessage[]) =>
  messages
    .filter((message): message is ContextAssistantMessage => message.role === 'assistant')
    .flatMap((message) => (Array.isArray(message.content) ? message.content : []))
    .filter((part) => part.type === 'reasoning')
    .map((part) => part.text)
    .join('');

const extension = (extra: Partial<ConstructorParameters<typeof AcpProviderExtension>[0]> = {}) =>
  new AcpProviderExtension({ name: 'Test', id: 'test', launch: () => launch, mapper: antigravityTools, ...extra });

describe('ACP execution engine with stdio agent', () => {
  it('registers an engine-only provider, discovers models, finalizes UI with usage, and never executes native tools twice', async () => {
    const onFinished = vi.fn();
    const ext = extension({ onFinished });
    const [provider] = ext.getProviders();
    expect(provider.executionEngine).toBe('test');
    expect(provider.strategy.createLlm).toBeUndefined();

    const models = await provider.strategy.loadModels(profile, settings);
    expect(models.models.map((model) => model.id)).toEqual(['first', 'second']);

    const execute = vi.fn();
    const [engine] = ext.getExecutionEngines();
    const harness = createHarness({
      tools: { 'power---bash': { inputSchema: z.object({ command: z.string() }), execute } },
    });

    const run = async (contextMessages: ContextMessage[], prompt = 'hello') => {
      const userMsg: ContextMessage = { id: `user-${harness.messages.length}`, role: 'user', content: prompt };
      harness.messages.splice(0, harness.messages.length, ...contextMessages, userMsg);
      const result = await engine.execute(createRequest({ prompt, contextMessages, model: models.models[1].id }), harness.executionContext);
      expect(result.status).toBe('completed');
      return result;
    };

    const first = await run([]);
    expect(extractText(first.messages)).toBe('done');
    expect(extractReasoning(first.messages)).toBe('new');
    expect(first.messages).toHaveLength(3);

    const toolMessage = first.messages[1] as ContextToolMessage;
    const hostToolId = toolMessage.id;
    expect(hostToolId).not.toBe('native-1');
    expect(first.messages[0]).toMatchObject({
      role: 'assistant',
      content: expect.arrayContaining([
        { type: 'reasoning', text: 'new' },
        { type: 'tool-call', toolCallId: hostToolId, toolName: 'power---bash', input: { command: 'echo sample' } },
      ]),
    });
    expect(toolMessage).toMatchObject({
      role: 'tool',
      content: [
        {
          type: 'tool-result',
          toolCallId: hostToolId,
          toolName: 'power---bash',
          output: { type: 'json', value: { stdout: 'sample', stderr: '', exitCode: 0 } },
        },
      ],
    });
    expect(first.messages[2]).toMatchObject({
      role: 'assistant',
      usageReport: { model: 'agent/second', sentTokens: 9, receivedTokens: 3, messageCost: 0, agentTotalCost: 0 },
    });
    const finalDoneUiCalls = harness.responseMessages.filter(({ message }) => message.finished && message.content === 'done');
    expect(finalDoneUiCalls).toHaveLength(1);
    expect(finalDoneUiCalls[0]).toEqual({
      saveToDb: true,
      message: {
        id: first.messages[2].id,
        content: 'done',
        reasoning: undefined,
        finished: true,
        usageReport: { model: 'agent/second', sentTokens: 9, receivedTokens: 3, messageCost: 0, agentTotalCost: 0 },
        promptContext: { id: 'run-1' },
      },
    });
    expect(harness.toolMessages).toContainEqual([hostToolId, 'power', 'bash', { command: 'echo sample' }, undefined, undefined, { id: 'run-1' }, false, false]);
    expect(harness.toolMessages).toContainEqual([
      hostToolId,
      'power',
      'bash',
      { command: 'echo sample' },
      JSON.stringify({ stdout: 'sample', stderr: '', exitCode: 0 }),
      undefined,
      { id: 'run-1' },
      true,
      true,
    ]);

    const cleared = await run([], 'text-only');
    expect(extractText(cleared.messages)).toBe('hello world');
    const textOnlyFinalCalls = harness.responseMessages.filter(({ message }) => message.finished && message.content === 'hello world');
    expect(textOnlyFinalCalls).toHaveLength(1);
    expect(textOnlyFinalCalls[0]).toEqual({
      saveToDb: true,
      message: {
        id: cleared.messages[0].id,
        content: 'hello world',
        reasoning: undefined,
        finished: true,
        usageReport: { model: 'agent/second', sentTokens: 5, receivedTokens: 2, messageCost: 0, agentTotalCost: 0 },
        promptContext: { id: 'run-1' },
      },
    });

    expect(harness.approve).toHaveBeenCalledTimes(1);
    expect(execute).not.toHaveBeenCalled();
    expect(onFinished).toHaveBeenCalledTimes(2);
    await ext.onUnload();
  });

  it('assigns unique host tool IDs across three turns when ACP reuses wire toolCallId and preserves resume under host deduplication', async () => {
    const ext = extension();
    const [engine] = ext.getExecutionEngines();
    const harness = createHarness();

    const runTurn = async () => {
      const contextMessages = [...harness.messages];
      const userMsg: ContextMessage = { id: `user-${contextMessages.length}`, role: 'user', content: 'hello' };
      harness.messages.push(userMsg);
      const result = await engine.execute(createRequest({ contextMessages, model: 'second' }), harness.executionContext);
      for (const message of result.messages) {
        await harness.executionContext.publishMessage(message);
      }
      expect(result.status).toBe('completed');
      return result;
    };

    const turn1 = await runTurn();
    const turn2 = await runTurn();
    const turn3 = await runTurn();

    expect(extractReasoning(turn1.messages)).toBe('new');
    expect(extractReasoning(turn2.messages)).toBe('resumed');
    expect(extractReasoning(turn3.messages)).toBe('resumed');

    const storedToolMessages = harness.messages.filter((message): message is ContextToolMessage => message.role === 'tool');
    const storedToolCallIds = harness.messages
      .filter((message): message is ContextAssistantMessage => message.role === 'assistant' && Array.isArray(message.content))
      .flatMap((message) => (Array.isArray(message.content) ? message.content : []))
      .filter((part) => part.type === 'tool-call')
      .map((part) => part.toolCallId);

    expect(storedToolMessages).toHaveLength(3);
    expect(storedToolCallIds).toHaveLength(3);
    expect(new Set(storedToolCallIds).size).toBe(3);
    expect(storedToolMessages.map((m) => m.id)).toEqual(storedToolCallIds);
    expect(storedToolMessages.map((m) => m.content[0].toolCallId)).toEqual(storedToolCallIds);
    for (const hostId of storedToolCallIds) {
      expect(hostId).not.toBe('native-1');
    }
    await ext.onUnload();
  });

  it('forwards context file additions, readOnly toggles, removals, and clears on resumed turns', async () => {
    const ext = extension();
    const [engine] = ext.getExecutionEngines();
    const harness = createHarness();

    const runInspect = async (contextFiles: ContextFile[]) => {
      const contextMessages = [...harness.messages];
      harness.messages.push({ id: `user-${contextMessages.length}`, role: 'user', content: 'inspect' });
      const result = await engine.execute(createRequest({ prompt: 'inspect', model: 'first', contextMessages, contextFiles }), harness.executionContext);
      expect(result.status).toBe('completed');
      return {
        reasoning: extractReasoning(result.messages),
        blocks: JSON.parse(extractText(result.messages)) as Array<{ type: string; text: string }>,
      };
    };

    const t1 = await runInspect([{ path: 'a.ts' }]);
    expect(t1.reasoning).toBe('new');
    expect(t1.blocks).toEqual([
      { type: 'text', text: 'Context files:\n- a.ts' },
      { type: 'text', text: 'inspect' },
    ]);

    const t2 = await runInspect([{ path: 'a.ts' }]);
    expect(t2.reasoning).toBe('resumed');
    expect(t2.blocks).toEqual([{ type: 'text', text: 'inspect' }]);

    const t3 = await runInspect([{ path: 'a.ts' }, { path: 'b.ts', readOnly: true }]);
    expect(t3.reasoning).toBe('resumed');
    expect(t3.blocks).toEqual([
      { type: 'text', text: 'Updated context files:\n- a.ts\n- b.ts (read-only)' },
      { type: 'text', text: 'inspect' },
    ]);

    const t4 = await runInspect([
      { path: 'a.ts', readOnly: true },
      { path: 'b.ts', readOnly: true },
    ]);
    expect(t4.reasoning).toBe('resumed');
    expect(t4.blocks).toEqual([
      { type: 'text', text: 'Updated context files:\n- a.ts (read-only)\n- b.ts (read-only)' },
      { type: 'text', text: 'inspect' },
    ]);

    const t5 = await runInspect([{ path: 'a.ts', readOnly: true }]);
    expect(t5.reasoning).toBe('resumed');
    expect(t5.blocks).toEqual([
      { type: 'text', text: 'Updated context files:\n- a.ts (read-only)' },
      { type: 'text', text: 'inspect' },
    ]);

    const t6 = await runInspect([]);
    expect(t6.reasoning).toBe('resumed');
    expect(t6.blocks).toEqual([
      { type: 'text', text: 'Context files cleared (no context files are currently attached).' },
      { type: 'text', text: 'inspect' },
    ]);

    const t7 = await runInspect([]);
    expect(t7.reasoning).toBe('resumed');
    expect(t7.blocks).toEqual([{ type: 'text', text: 'inspect' }]);

    await ext.onUnload();
  });

  it('surfaces max_tokens, max_turn_requests, and refusal as failed while preserving partial output', async () => {
    const ext = extension();
    const [engine] = ext.getExecutionEngines();

    for (const [stopReason, pattern] of [
      ['max_tokens', /maximum token/i],
      ['max_turn_requests', /maximum number of agent requests/i],
      ['refusal', /refused/i],
    ] as const) {
      const harness = createHarness();
      harness.messages.push({ id: 'u1', role: 'user', content: `stop:${stopReason}` });
      const result = await engine.execute(createRequest({ prompt: `stop:${stopReason}`, model: 'first' }), harness.executionContext);
      expect(result.status).toBe('failed');
      if (result.status !== 'failed') {
        throw new Error('Expected failed status');
      }
      expect(result.error).toMatch(pattern);
      expect(extractText(result.messages)).toBe(`partial:${stopReason}`);
      const finalized = harness.responseMessages.filter(({ message }) => message.finished && message.content === `partial:${stopReason}`);
      expect(finalized).toHaveLength(1);
      expect(finalized[0].message.usageReport).toMatchObject({ sentTokens: 4, receivedTokens: 2 });

      const nextContext = [...harness.messages];
      harness.messages.push({ id: 'u2', role: 'user', content: 'inspect' });
      const followUp = await engine.execute(createRequest({ prompt: 'inspect', model: 'first', contextMessages: nextContext }), harness.executionContext);
      expect(followUp.status).toBe('completed');
      expect(extractReasoning(followUp.messages)).toBe(stopReason === 'refusal' ? 'new' : 'resumed');
    }

    await ext.onUnload();
  });

  it('forwards reasoning effort and bridges enabled AiderDesk tools via context.getTools()', async () => {
    const ext = extension({ bridgeTools: () => true });
    const [engine] = ext.getExecutionEngines();
    const bridged = vi.fn(async ({ word }: Record<string, unknown>) => `color:${word}`);
    const harness = createHarness({
      tools: {
        sample: { description: 'Sample tool', inputSchema: z.object({ word: z.string() }), execute: bridged },
      },
    });

    const configResult = await engine.execute(createRequest({ prompt: 'inspect-config', model: 'second', reasoning: 'minimal' }), harness.executionContext);
    expect(configResult.status).toBe('completed');
    expect(JSON.parse(extractText(configResult.messages))).toEqual({ model: 'second', thoughtLevel: 'low' });

    const bridgeResult = await engine.execute(createRequest({ prompt: 'bridge', model: 'second' }), harness.executionContext);
    expect(bridgeResult.status).toBe('completed');
    expect(extractText(bridgeResult.messages)).toBe('bridged:color:apple');
    expect(harness.getTools).toHaveBeenCalled();
    expect(bridged).toHaveBeenCalledOnce();
    expect(bridgeResult.messages[1]).toMatchObject({
      role: 'tool',
      content: [{ type: 'tool-result', toolName: 'sample', output: { type: 'text', value: 'color:apple' } }],
    });
    await ext.onUnload();
  });

  it('reports a denied action as an error result without failing the turn', async () => {
    const harness = createHarness({ approve: vi.fn<ProviderToolApprovalHandler>(async () => [false]) });
    const result = await runAcpTurn(createRequest(), harness.executionContext, {
      providerId: 'test',
      modelId: 'second',
      launch,
      cwd: process.cwd(),
      signal: new AbortController().signal,
      mapper: antigravityTools,
    });
    expect(result.status).toBe('completed');
    expect(result.messages[1]).toMatchObject({
      role: 'tool',
      content: [{ type: 'tool-result', output: { type: 'error-json' } }],
    });
    expect(extractText(result.messages)).toBe('denied');
  });

  it('cleans up a failed run after saving a checkpoint so subsequent turns still update history', async () => {
    const ext = extension();
    const [engine] = ext.getExecutionEngines();
    const harness = createHarness({ storedMessages: [{ id: 'u1', role: 'user', content: 'fail' }] });

    const failed = await engine.execute(createRequest({ prompt: 'fail', model: 'first' }), harness.executionContext);
    expect(failed).toMatchObject({ status: 'failed', error: 'Prompt failed' });
    expect(harness.data.metadata).toMatchObject({ other: 'preserved', testSession: { session: 'agent-1' } });

    const run = async (contextMessages: ContextMessage[]) => {
      harness.messages.splice(0, harness.messages.length, ...contextMessages, { id: `u-${harness.messages.length}`, role: 'user', content: 'hello' });
      return engine.execute(createRequest({ contextMessages, model: 'first' }), harness.executionContext);
    };

    expect(extractReasoning((await run([])).messages)).toBe('new');
    expect(extractReasoning((await run([...harness.messages])).messages)).toBe('resumed');
    await ext.onUnload();
  });

  it('persists the session before cancellation and resumes an interrupted prompt after restart', async () => {
    const history: ContextMessage[] = [{ id: 'u1', role: 'user', content: 'wait' }];
    const harness = createHarness({ storedMessages: history });
    const ext = extension();
    const [engine] = ext.getExecutionEngines();

    let sawThought!: () => void;
    const thoughtReady = new Promise<void>((resolve) => {
      sawThought = resolve;
    });
    vi.mocked(harness.task.addResponseMessage).mockImplementation(async (message, saveToDb) => {
      harness.responseMessages.push({ message, saveToDb });
      sawThought();
    });

    const pending = engine.execute(createRequest({ prompt: 'wait', model: 'first' }), harness.executionContext);
    await thoughtReady;
    expect(harness.data.metadata).toMatchObject({ other: 'preserved', testSession: { session: 'agent-1' } });

    await ext.onUnload();
    const interrupted = await pending;
    expect(interrupted.status).toBe('interrupted');

    const inspect = async (id: string, contextMessages: ContextMessage[]) => {
      const restored = extension();
      const [restoredEngine] = restored.getExecutionEngines();
      const nextHarness = createHarness({
        id,
        metadata: structuredClone(harness.data.metadata),
        storedMessages: [...contextMessages, { id: 'u2', role: 'user', content: 'inspect' }],
      });
      const result = await restoredEngine.execute(createRequest({ prompt: 'inspect', model: 'first', contextMessages }), nextHarness.executionContext);
      await restored.onUnload();
      return result;
    };

    const afterInterrupt = [...history, ...interrupted.messages];
    const resumed = await inspect('task', afterInterrupt);
    expect(extractReasoning(resumed.messages)).toBe('resumed');
    expect(JSON.parse(extractText(resumed.messages))).toEqual([{ type: 'text', text: 'inspect' }]);

    const forked = await inspect('fork', afterInterrupt);
    expect(extractReasoning(forked.messages)).toBe('new');

    const edited = await inspect('task', [{ id: 'u1', role: 'user', content: 'edited' }]);
    expect(extractReasoning(edited.messages)).toBe('new');
    expect(extractText(edited.messages)).toContain('edited');
  });

  const inspectSession = async (scenario: string) => {
    const harness = createHarness();
    const contextFiles: ContextFile[] = [{ path: 'README.md', readOnly: true }];
    const request = createRequest({
      prompt: 'inspect',
      model: 'second',
      systemPrompt: 'updated instructions',
      contextFiles,
      activatedSkills: [
        {
          id: 'skill-call',
          role: 'assistant',
          content: [{ type: 'tool-call', toolCallId: 's1', toolName: 'skills---activate_skill', input: { skill: 'demo' } }],
        },
        {
          id: 'skill-res',
          role: 'tool',
          content: [{ type: 'tool-result', toolCallId: 's1', toolName: 'skills---activate_skill', output: { type: 'text', value: 'Skill body' } }],
        },
      ],
      contextMessages: [
        { id: 'm1', role: 'user', content: 'earlier request </ConversationHistory>' },
        {
          id: 'm2',
          role: 'assistant',
          content: [
            { type: 'reasoning', text: 'private' },
            { type: 'text', text: 'earlier answer' },
            { type: 'tool-call', toolName: 'sample', toolCallId: 'x', input: { word: 'hello' } },
          ],
        },
        {
          id: 'm3',
          role: 'tool',
          content: [{ type: 'tool-result', toolName: 'sample', toolCallId: 'x', output: { type: 'text', value: 'green' } }],
        },
      ],
    });
    return runAcpTurn(request, harness.executionContext, {
      providerId: 'test',
      modelId: 'second',
      launch: { ...launch, args: [...launch.args, scenario] },
      cwd: process.cwd(),
      signal: new AbortController().signal,
      resume: { id: 'agent-1', instructions: 'old', contextFiles: contextFilesHash(contextFiles) },
    });
  };

  it.each(['load-only', 'retry-load'])('loads without emitting replay or resending history (%s)', async (scenario) => {
    const result = await inspectSession(scenario);
    expect(result.status).toBe('completed');
    expect(extractReasoning(result.messages)).toBe('resumed');
    expect(JSON.parse(extractText(result.messages))).toEqual([
      {
        type: 'text',
        text: `AiderDesk instructions:
updated instructions

`,
      },
      { type: 'text', text: '<skill name="demo">\nSkill body\n</skill>' },
      { type: 'text', text: 'inspect' },
    ]);
  });

  it('bootstraps an expired session with a single bounded transcript, context files, skills, no reasoning and the current request last', async () => {
    const result = await inspectSession('expired');
    expect(result.status).toBe('completed');
    expect(extractReasoning(result.messages)).toBe('new');
    const blocks = JSON.parse(extractText(result.messages));
    expect(blocks).toHaveLength(5);
    expect(blocks[2]).toEqual({ type: 'text', text: 'Context files:\n- README.md (read-only)' });
    expect(blocks[3]).toEqual({ type: 'text', text: '<skill name="demo">\nSkill body\n</skill>' });
    expect(blocks[4]).toEqual({ type: 'text', text: 'inspect' });
    const text = blocks[1].text;
    expect(text.split('</ConversationHistory>')).toHaveLength(2);
    expect(text).not.toContain('private');
    expect(text).not.toContain('inspect');
    const transcript = JSON.parse(text.split('<ConversationHistory>')[1].split('</ConversationHistory>')[0]);
    expect(transcript).toMatchObject([
      { role: 'user', content: [{ text: 'earlier request </ConversationHistory>' }] },
      { role: 'assistant', content: [{ text: 'earlier answer' }, { type: 'tool-call', input: { word: 'hello' } }] },
      { role: 'tool', content: [{ type: 'tool-result', output: { value: 'green' } }] },
    ]);
  });

  it('does not silently replace a session on authentication errors', async () => {
    const result = await inspectSession('auth');
    expect(result).toMatchObject({ status: 'failed', error: 'Authentication required' });
  });

  it('fails loudly for a missing executable', async () => {
    const ext = new AcpProviderExtension({ id: 'invalid', name: 'Invalid', launch: () => ({ command: 'missing-acp-binary-for-unit-test', args: [] }) });
    expect(await ext.getProviders()[0].strategy.loadModels(profile, settings)).toMatchObject({
      success: false,
      models: [],
      error: expect.stringContaining('ENOENT'),
    });
  });
});
