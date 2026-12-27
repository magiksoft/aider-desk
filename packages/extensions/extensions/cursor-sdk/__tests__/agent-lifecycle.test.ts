import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import CursorSdkExtension from '../index';

import type { ExecutionRequest, ExecutionContext, ContextAssistantMessage, ContextToolMessage } from '@aiderdesk/extensions';

const sdk = vi.hoisted(() => ({
  create: vi.fn(),
  resume: vi.fn(),
  list: vi.fn(),
}));
vi.mock('@cursor/sdk', () => ({
  Agent: { create: sdk.create, resume: sdk.resume },
  Cursor: { models: { list: sdk.list } },
}));

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

const setup = (signal?: AbortSignal, resume = false) => {
  const run = {
    id: 'run',
    supports: () => true,
    cancel: vi.fn(async () => {}),
    wait: vi.fn(async () => ({ status: 'finished' })),
  };
  const agent = {
    agentId: 'agent',
    reload: vi.fn(async () => {}),
    send: vi.fn(async () => run),
    [Symbol.asyncDispose]: vi.fn(async () => {}),
  };
  sdk.create.mockResolvedValue(agent);
  sdk.resume.mockResolvedValue(agent);
  const task = {
    data: { id: 'task', metadata: resume ? { cursorAgentId: 'existing' } : {} },
    getTaskDir: () => '/task/workspace',
    updateTask: vi.fn(async () => {}),
    addContextMessage: vi.fn(async () => {}),
    addLogMessage: vi.fn(),
    addLoadingMessage: vi.fn(),
    addResponseMessage: vi.fn(),
  };
  const context = {
    getTaskContext: () => task,
    getModelConfigs: async () => [],
    log: vi.fn(),
  };
  const event = {
    providerProfile: { id: 'cursor-sdk' },
    model: 'auto',
    prompt: 'Hello',
    agentProfile: { enabledServers: [] },
    signal: signal ?? new AbortController().signal,
    contextMessages: [],
    activatedSkills: [],
  } as unknown as ExecutionRequest;
  const extension = new CursorSdkExtension();
  const execution = {
    extension: context,
    task,
    publishMessage: task.addContextMessage,
  } as unknown as ExecutionContext;
  const [engine] = extension.getExecutionEngines();
  return { extension, event, context: execution, task, agent, run, engine };
};

beforeEach(() => {
  vi.resetAllMocks();
  sdk.list.mockResolvedValue([]);
  vi.stubEnv('CURSOR_API_KEY', 'test-private-key');
});
afterEach(() => vi.unstubAllEnvs());

const skillMessages = (name: string): [ContextAssistantMessage, ContextToolMessage] => [
  {
    id: `${name}-assistant`,
    role: 'assistant',
    content: [
      {
        type: 'tool-call',
        toolCallId: name,
        toolName: 'skills---activate_skill',
        input: { skill: name },
      },
    ],
  },
  {
    id: `${name}-tool`,
    role: 'tool',
    content: [
      {
        type: 'tool-result',
        toolCallId: name,
        toolName: 'skills---activate_skill',
        output: { type: 'text', value: `${name} instructions` },
      },
    ],
  },
];

describe('Cursor execution engine', () => {
  it('routes its provider through the engine rather than a fake LLM', () => {
    const { extension, engine, context } = setup();
    const [provider] = extension.getProviders(context.extension);
    expect(provider.executionEngine).toBe(engine.id);
    expect(provider.strategy.createLlm).toBeUndefined();
  });

  it('uses host-activated skills without republishing the prompt', async () => {
    const { engine, event, context, task, agent } = setup();
    event.activatedSkills = skillMessages('writing-tests');
    event.contextMessages = [{ id: 'previous-user', role: 'user', content: 'Previous prompt' }];
    await expect(engine.execute(event, context)).resolves.toEqual({
      status: 'completed',
      messages: [],
    });
    expect(agent.send).toHaveBeenCalledWith('<skill name="writing-tests">\nwriting-tests instructions\n</skill>\n\nHello', expect.anything());
    expect(task.addContextMessage).not.toHaveBeenCalled();
  });

  it('sends ordinary prompts and returns streamed messages', async () => {
    const { engine, event, context, agent, run, task } = setup();
    agent.send.mockImplementation(async (...args: unknown[]) => {
      const options = args[1] as { onDelta: (data: unknown) => void };
      options.onDelta({ update: { type: 'text-delta', text: 'Hi!' } });
      return run;
    });
    const result = await engine.execute(event, context);
    expect(agent.send).toHaveBeenCalledWith('Hello', expect.anything());
    expect(result).toMatchObject({
      status: 'completed',
      messages: [{ role: 'assistant', content: [{ type: 'text', text: 'Hi!' }] }],
    });
    expect(task.addContextMessage).toHaveBeenCalledExactlyOnceWith(result.messages[0]);
  });

  it('injects multiple skills once and preserves images', async () => {
    const { engine, event, context, agent } = setup();
    event.activatedSkills = [...skillMessages('writing-tests'), ...skillMessages('review')];
    event.contextMessages = skillMessages('writing-tests');
    event.images = ['data:image/png;base64,aGVsbG8='];
    await engine.execute(event, context);
    expect(agent.send).toHaveBeenCalledWith(
      {
        text: '<skill name="writing-tests">\nwriting-tests instructions\n</skill>\n\n<skill name="review">\nreview instructions\n</skill>\n\nHello',
        images: [{ data: 'aGVsbG8=', mimeType: 'image/png' }],
      },
      expect.anything(),
    );
  });
});

describe('Cursor extension lifecycle integration', () => {
  it('does not create an agent for an already-aborted prompt', async () => {
    const controller = new AbortController();
    controller.abort();
    const { engine, event, context } = setup(controller.signal);
    await expect(engine.execute(event, context)).resolves.toEqual({
      status: 'interrupted',
      messages: [],
    });
    expect(sdk.create).not.toHaveBeenCalled();
  });

  it.each([false, true])('disposes late acquisition without sending after interruption (resume=%s)', async (resume) => {
    const controller = new AbortController();
    const { engine, event, context, agent, task } = setup(controller.signal, resume);
    const acquisition = deferred<typeof agent>();
    (resume ? sdk.resume : sdk.create).mockReturnValue(acquisition.promise);
    const pending = engine.execute(event, context);
    await vi.waitFor(() => expect(resume ? sdk.resume : sdk.create).toHaveBeenCalled());
    controller.abort();
    acquisition.resolve(agent);
    await pending;
    expect(agent.send).not.toHaveBeenCalled();
    expect(agent[Symbol.asyncDispose]).toHaveBeenCalledTimes(1);
    expect(task.addLogMessage).not.toHaveBeenCalledWith('error', expect.anything());
    expect(task.updateTask).not.toHaveBeenCalledWith(expect.objectContaining({ metadata: {} }));
  });

  it('cancels a run arriving after send was interrupted', async () => {
    const controller = new AbortController();
    const { engine, event, context, agent, run } = setup(controller.signal);
    const sending = deferred<typeof run>();
    agent.send.mockReturnValue(sending.promise);
    const pending = engine.execute(event, context);
    await vi.waitFor(() => expect(agent.send).toHaveBeenCalled());
    controller.abort();
    sending.resolve(run);
    await pending;
    expect(run.cancel).toHaveBeenCalledTimes(1);
    expect(run.wait).not.toHaveBeenCalled();
    expect(agent[Symbol.asyncDispose]).toHaveBeenCalledTimes(1);
  });

  it('resumes the saved conversation and maps an SDK cancellation to interruption', async () => {
    const { engine, event, context, agent, run } = setup(undefined, true);
    event.prompt = null;
    run.wait.mockResolvedValue({ status: 'cancelled' });
    await expect(engine.execute(event, context)).resolves.toEqual({ status: 'interrupted', messages: [] });
    expect(sdk.resume).toHaveBeenCalledWith('existing', expect.objectContaining({ local: expect.objectContaining({ cwd: '/task/workspace' }) }));
    expect(sdk.create).not.toHaveBeenCalled();
    expect(agent.send).toHaveBeenCalledWith('Continue where you left off.', expect.anything());
  });

  it('rejects overlapping task runs and releases the reservation on completion', async () => {
    const { engine, event, context, agent } = setup();
    const acquisition = deferred<typeof agent>();
    sdk.create.mockReturnValueOnce(acquisition.promise);
    const pending = engine.execute(event, context);
    await vi.waitFor(() => expect(sdk.create).toHaveBeenCalledTimes(1));
    await expect(engine.execute(event, context)).resolves.toMatchObject({
      status: 'failed',
      error: expect.stringContaining('already active'),
    });
    expect(sdk.create).toHaveBeenCalledTimes(1);
    acquisition.resolve(agent);
    await pending;
    await engine.execute(event, context);
    expect(sdk.create).toHaveBeenCalledTimes(2);
  });

  it('reports terminal run errors with code and redacted key, without retrying', async () => {
    const { engine, event, context, run } = setup();
    run.wait.mockResolvedValue({
      status: 'error',
      error: { message: 'Failed test-private-key', code: 'AUTH' },
    } as never);
    const result = await engine.execute(event, context);
    expect(result).toMatchObject({
      status: 'failed',
      error: expect.stringContaining('code=AUTH'),
    });
    expect(JSON.stringify(result)).not.toContain('test-private-key');
    expect(sdk.create).toHaveBeenCalledTimes(1);
  });

  it('marks setup sessions cancelled on unload', async () => {
    const { engine, extension, event, context, agent } = setup();
    const acquisition = deferred<typeof agent>();
    sdk.create.mockReturnValue(acquisition.promise);
    const pending = engine.execute(event, context);
    await vi.waitFor(() => expect(sdk.create).toHaveBeenCalled());
    await extension.onUnload();
    acquisition.resolve(agent);
    await pending;
    expect(agent.send).not.toHaveBeenCalled();
  });
});
