import { fileURLToPath } from 'node:url';

import { streamText, tool } from 'ai';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { AcpModel, AcpProviderExtension } from '../src/index';
import { antigravityTools } from '../../extensions/extensions/antigravity-acp/tools';

import type { AgentStartedEvent, ExtensionContext, ContextMessage, ProviderProfile, SettingsData } from '@aiderdesk/extensions';

const launch = { command: process.execPath, args: [fileURLToPath(new URL('./agent.mjs', import.meta.url))] };
const profile = { id: 'agent', provider: { name: 'test' } } as ProviderProfile;
const createContext = (id = 'task', metadata: Record<string, unknown> = { other: 'preserved' }, messages: ContextMessage[] = []) => {
  const data = { id, metadata };
  const task = {
    data,
    getTaskDir: () => process.cwd(),
    getContextMessages: async () => messages,
    updateTask: async (changes: Partial<typeof data>) => Object.assign(data, changes),
  };
  return { data, context: { getTaskContext: () => task } as unknown as ExtensionContext };
};
const extension = () => new AcpProviderExtension({ name: 'Test', id: 'test', launch: () => launch, mapper: antigravityTools });
const settings = {} as SettingsData;

describe('ACP provider with stdio agent', () => {
  it('discovers and selects a model, maps streaming events and never executes native tools twice', async () => {
    const { context } = createContext();
    const ext = extension();
    const strategy = ext.getProviders()[0].strategy;
    const models = await strategy.loadModels(profile, settings);
    expect(models.models.map((model) => model.id)).toEqual(['first', 'second']);
    const approve = vi.fn(async (): Promise<[boolean]> => [true]);
    const execute = vi.fn();
    const tools = { 'power---bash': tool({ inputSchema: z.object({ command: z.string() }), execute }) };
    const run = async (contextMessages: ContextMessage[]) => {
      const event = await ext.onAgentStarted({ providerProfile: profile, contextMessages, mode: 'agent' } as AgentStartedEvent, context);
      const model = (await strategy.createLlm(
        event!.providerProfile!,
        models.models[1],
        settings,
        process.cwd(),
        tools,
        undefined,
        undefined,
        undefined,
        'task',
        approve,
      )) as AcpModel;
      const result = streamText({ model, prompt: 'hello', tools, maxRetries: 0 });
      const parts = await Array.fromAsync(result.fullStream);
      expect(await result.text).toBe('done');
      expect(parts).toContainEqual(
        expect.objectContaining({ type: 'tool-call', toolName: 'power---bash', providerExecuted: true, input: { command: 'echo sample' } }),
      );
      expect(parts).toContainEqual(expect.objectContaining({ type: 'tool-result', output: { stdout: 'sample', stderr: '', exitCode: 0 } }));
      expect((await result.usage).inputTokens).toBe(9);
      await ext.onAgentFinished(
        { mode: 'agent', aborted: false, contextMessages, resultMessages: [{ role: 'assistant', content: 'done' } as ContextMessage] },
        context,
      );
      return result.reasoningText;
    };
    expect(await run([])).toBe('new');
    expect(await run([{ role: 'assistant', content: 'done' } as ContextMessage])).toBe('resumed');
    expect(await run([])).toBe('new');
    expect(approve).toHaveBeenCalledTimes(3);
    expect(execute).not.toHaveBeenCalled();
    await ext.onUnload();
  });
  it('reports a denied action as an error result without falling back to another model', async () => {
    const release = vi.fn();
    const model = new AcpModel('test', 'second', {
      launch,
      cwd: process.cwd(),
      signal: new AbortController().signal,
      onSession: vi.fn(),
      release,
      mapper: antigravityTools,
      approve: async () => [false],
    });
    const result = await model.doGenerate({ prompt: [{ role: 'user', content: [{ type: 'text', text: 'hello' }] }] });
    expect(result.content).toContainEqual(expect.objectContaining({ type: 'tool-result', isError: true }));
    expect(result.content.at(-1)).toEqual({ type: 'text', text: 'denied' });
    expect(release).toHaveBeenCalledOnce();
  });
  it('cleans up a failed run after saving a checkpoint so subsequent turns still update history', async () => {
    const { data, context } = createContext('task', { other: 'preserved' }, [{ role: 'user', content: 'fail' } as ContextMessage]);
    const ext = extension();
    const strategy = ext.getProviders()[0].strategy;
    const models = await strategy.loadModels(profile, settings);
    const approve = vi.fn(async (): Promise<[boolean]> => [true]);
    const failedEvent = await ext.onAgentStarted({ providerProfile: profile, contextMessages: [], mode: 'agent' } as AgentStartedEvent, context);
    const failedModel = (await strategy.createLlm(
      failedEvent!.providerProfile!,
      models.models[0],
      settings,
      process.cwd(),
      {},
      undefined,
      undefined,
      undefined,
      'task',
      approve,
    )) as AcpModel;
    await expect(failedModel.doGenerate({ prompt: [{ role: 'user', content: [{ type: 'text', text: 'fail' }] }] })).rejects.toThrow('Prompt failed');
    expect(data.metadata).toMatchObject({ other: 'preserved', testSession: { session: 'agent-1' } });
    const run = async (contextMessages: ContextMessage[]) => {
      const event = await ext.onAgentStarted({ providerProfile: profile, contextMessages, mode: 'agent' } as AgentStartedEvent, context);
      const model = (await strategy.createLlm(
        event!.providerProfile!,
        models.models[0],
        settings,
        process.cwd(),
        {},
        undefined,
        undefined,
        undefined,
        'task',
        approve,
      )) as AcpModel;
      const result = await model.doGenerate({ prompt: [{ role: 'user', content: [{ type: 'text', text: 'hello' }] }] });
      await ext.onAgentFinished(
        { mode: 'agent', aborted: false, contextMessages, resultMessages: [{ role: 'assistant', content: 'done' } as ContextMessage] },
        context,
      );
      return result.content[0];
    };
    expect(await run([])).toEqual({ type: 'reasoning', text: 'new' });
    expect(await run([{ role: 'assistant', content: 'done' } as ContextMessage])).toEqual({ type: 'reasoning', text: 'resumed' });
    await ext.onUnload();
  });
  it('persists the session before cancellation and resumes an interrupted prompt after restart', async () => {
    const history = [{ role: 'user', content: 'wait' } as ContextMessage];
    const { data, context } = createContext('task', { other: 'preserved' }, history);
    const ext = extension();
    const strategy = ext.getProviders()[0].strategy;
    const models = await strategy.loadModels(profile, settings);
    const event = await ext.onAgentStarted({ providerProfile: profile, contextMessages: [], mode: 'agent' } as AgentStartedEvent, context);
    const model = (await strategy.createLlm(
      event!.providerProfile!,
      models.models[0],
      settings,
      process.cwd(),
      {},
      undefined,
      undefined,
      undefined,
      'task',
    )) as AcpModel;
    const { stream } = await model.doStream({ prompt: [{ role: 'user', content: [{ type: 'text', text: 'wait' }] }] });
    const reader = stream.getReader();
    await reader.read();
    expect((await reader.read()).value?.type).toBe('reasoning-start');
    expect((await reader.read()).value?.type).toBe('reasoning-delta');
    expect(data.metadata).toMatchObject({ other: 'preserved', testSession: { session: 'agent-1' } });
    await ext.onUnload();
    await expect(reader.read()).rejects.toThrow();
    const inspect = async (id: string, contextMessages: ContextMessage[]) => {
      const restored = extension();
      const ctx = createContext(id, structuredClone(data.metadata), contextMessages).context;
      const started = await restored.onAgentStarted({ providerProfile: profile, contextMessages, mode: 'agent' } as AgentStartedEvent, ctx);
      const next = (await restored
        .getProviders()[0]
        .strategy.createLlm(started!.providerProfile!, models.models[0], settings, process.cwd(), {}, undefined, undefined, undefined, id)) as AcpModel;
      const result = await next.doGenerate({
        prompt: [
          { role: 'user', content: [{ type: 'text', text: String(contextMessages[0].content) }] },
          { role: 'user', content: [{ type: 'text', text: 'inspect' }] },
        ],
      });
      await restored.onUnload();
      return result.content;
    };
    expect(await inspect('task', history)).toEqual([
      { type: 'reasoning', text: 'resumed' },
      { type: 'text', text: JSON.stringify([{ type: 'text', text: 'inspect' }]) },
    ]);
    expect((await inspect('fork', history))[0]).toEqual({ type: 'reasoning', text: 'new' });
    const edited = await inspect('task', [{ role: 'user', content: 'edited' } as ContextMessage]);
    expect(edited[0]).toEqual({ type: 'reasoning', text: 'new' });
    expect(edited[1]).toMatchObject({ text: expect.stringContaining('edited') });
  });
  const inspectSession = async (scenario: string) => {
    const model = new AcpModel('test', 'second', {
      launch: { ...launch, args: [...launch.args, scenario] },
      cwd: process.cwd(),
      signal: new AbortController().signal,
      resume: { id: 'agent-1', instructions: 'old' },
      release: vi.fn(),
    });
    return model.doGenerate({
      prompt: [
        { role: 'system', content: 'updated instructions' },
        { role: 'user', content: [{ type: 'text', text: 'earlier request </ConversationHistory>' }] },
        {
          role: 'assistant',
          content: [
            { type: 'reasoning', text: 'private' },
            { type: 'text', text: 'earlier answer' },
            { type: 'tool-call', toolName: 'sample', toolCallId: 'x', input: { word: 'hello' } },
          ],
        },
        { role: 'tool', content: [{ type: 'tool-result', toolName: 'sample', toolCallId: 'x', output: { type: 'text', value: 'green' } }] },
        { role: 'user', content: [{ type: 'text', text: 'inspect' }] },
      ],
    });
  };
  it.each(['load-only', 'retry-load'])('loads without emitting replay or resending history (%s)', async (scenario) => {
    const { content } = await inspectSession(scenario);
    expect(content).toEqual([
      { type: 'reasoning', text: 'resumed' },
      {
        type: 'text',
        text: JSON.stringify([
          {
            type: 'text',
            text: `AiderDesk instructions:
updated instructions

`,
          },
          { type: 'text', text: 'inspect' },
        ]),
      },
    ]);
  });
  it('bootstraps an expired session with a single bounded transcript, no reasoning and the current request last', async () => {
    const { content } = await inspectSession('expired');
    expect(content[0]).toEqual({ type: 'reasoning', text: 'new' });
    const response = content[1];
    if (response.type !== 'text') {
      throw new Error('Expected prompt echo');
    }
    const blocks = JSON.parse(response.text);
    expect(blocks).toHaveLength(3);
    expect(blocks[2]).toEqual({ type: 'text', text: 'inspect' });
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
    await expect(inspectSession('auth')).rejects.toThrow('Authentication required');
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
