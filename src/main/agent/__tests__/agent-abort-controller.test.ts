/**
 * Regression tests for Agent.runAgent abort controller registration.
 *
 * Agent.isRunning() reports registered controllers, Task.isPromptRunning() relies
 * on it, and it decides whether incoming prompts are queued or started concurrently.
 *
 * The dispatch-phase controller is constructed unconditionally (agent.ts), while the
 * run controller is only constructed when neither caller nor extension provided a
 * signal. Runs are stopped early right after registration and assertions are made on
 * how many controllers were constructed by agent code.
 */
import { describe, expect, it, vi } from 'vitest';
import { DefaultTaskState, type AgentProfile, type ContextMessage } from '@common/types';

import type { ExecutionEngineDefinition } from '@common/extensions';
import type { Task } from '@/task';

vi.mock('@/logger');

const { Agent: AgentClass } = await import('../agent');
type Agent = InstanceType<typeof AgentClass>;

const createAgent = (modelError?: Error) => {
  const modelManager = {
    getProviders: vi.fn(() => [{ id: 'test-provider', name: 'Test Provider', provider: { name: 'Test Provider' } }]),
    getCacheControl: vi.fn(() => null),
    getProviderParameters: vi.fn(() => ({})),
    getProviderOptions: vi.fn(() => ({})),
    // Escape hatch: stops the run right after controller registration
    normalizeMessages: vi.fn(() => {
      if (modelError) {
        return [];
      }
      throw new Error('stop');
    }),
    createLlm: vi.fn(async () => {
      throw modelError;
    }),
  };

  const extensionManager = {
    getExecutionMode: vi.fn(),
    resolveExecutionEngine: vi.fn(),
    dispatchEvent: vi.fn(async (_eventName: string, event: Record<string, unknown>) => ({ ...event })),
  };

  const agent = new AgentClass(
    ...([
      { getSettings: vi.fn(() => ({})) },
      { getProjectProfiles: vi.fn(() => ({})) },
      {},
      { getMergedServers: vi.fn(() => ({})) },
      modelManager,
      { captureAgentRun: vi.fn() },
      {},
      { getSystemPrompt: vi.fn(async () => 'system prompt') },
      extensionManager,
    ] as unknown as ConstructorParameters<typeof AgentClass>),
  ) as unknown as Agent;

  if (modelError) {
    agent['getAvailableTools'] = vi.fn(async () => ({}));
  }

  return { agent, extensionManager, modelManager };
};

const createTask = () =>
  ({
    taskId: 'test-task',
    getProjectDir: vi.fn(() => '/test/project'),
    getProject: vi.fn(() => ({ baseDir: '/test/project' })),
    project: { baseDir: '/test/project' },
    task: {},
    getContextMessages: vi.fn(async () => []),
    getContextFiles: vi.fn(async () => []),
    addContextMessage: vi.fn(async () => {}),
    createSkillMessages: vi.fn(),
    setLastRunError: vi.fn(),
    addLogMessage: vi.fn(),
    updateTask: vi.fn(async () => {}),
  }) as unknown as Task;

const profile = {
  id: 'test-profile',
  name: 'Test Profile',
  provider: 'test-provider',
  model: 'test-model',
  isSubagent: false,
} as AgentProfile;

type RunAgentArgs = Parameters<Agent['runAgent']>;

// Counts AbortController constructions performed by agent code, ignoring ones from the test itself
const withAgentAbortControllerCounting = async <T>(fn: () => Promise<T>): Promise<{ result: T; agentControllerCount: number }> => {
  const Original = global.AbortController;
  let count = 0;
  class Counting extends AbortController {
    constructor(...args: ConstructorParameters<typeof AbortController>) {
      super(...args);
      if ((new Error().stack ?? '').includes('/src/main/agent/')) {
        count++;
      }
    }
  }
  global.AbortController = Counting as typeof AbortController;
  try {
    const result = await fn();
    return { result, agentControllerCount: count };
  } finally {
    global.AbortController = Original;
  }
};

const stopExpected = async (promise: Promise<unknown>) =>
  promise.catch((error: unknown) => {
    if (!(error instanceof Error) || error.message !== 'stop') {
      throw error;
    }
  });

describe('Agent.runAgent abort controller registration', () => {
  it('creates its own controller after the onAgentStarted dispatch so the run reports as running', async () => {
    const { agent } = createAgent();

    const { agentControllerCount } = await withAgentAbortControllerCounting(async () => stopExpected(agent.runAgent(createTask(), profile, 'prompt')));

    // one for the temporary onAgentStarted dispatch, one for the actual run
    expect(agentControllerCount).toBe(2);
  });

  it('does not create its own controller when the extension provides one', async () => {
    const extensionSignal = new AbortController().signal;
    const { agent, extensionManager } = createAgent();
    extensionManager.dispatchEvent.mockImplementation(async (_eventName: string, event: Record<string, unknown>) => ({
      ...event,
      modelCallSettings: { ...(event.modelCallSettings as object), abortSignal: extensionSignal },
    }));

    const { agentControllerCount } = await withAgentAbortControllerCounting(async () => stopExpected(agent.runAgent(createTask(), profile, 'prompt')));

    // one for the temporary onAgentStarted dispatch only - the extension signal is kept for the run
    expect(agentControllerCount).toBe(1);
  });

  it('does not create its own controller when the caller provides one', async () => {
    const callerSignal = new AbortController().signal;
    const args: RunAgentArgs = [createTask(), profile, 'prompt', 'agent', undefined, undefined, undefined, undefined, true, callerSignal];
    const { agent } = createAgent();

    const { agentControllerCount } = await withAgentAbortControllerCounting(async () => stopExpected(agent.runAgent(...args)));

    // one for the temporary onAgentStarted dispatch only - it stays unregistered
    expect(agentControllerCount).toBe(1);
  });
});

describe('Agent.runAgent error propagation', () => {
  it('propagates subagent errors instead of returning incomplete messages', async () => {
    const error = new Error('model failure');
    const { agent } = createAgent(error);
    const task = createTask();

    await expect(agent.runAgent(task, { ...profile, isSubagent: true }, 'prompt', 'subagent')).rejects.toBe(error);
    expect(task.updateTask).not.toHaveBeenCalled();
    expect(agent.isRunning()).toBe(false);
  });

  it('preserves interrupted-state handling for main agent errors', async () => {
    const { agent } = createAgent(new Error('model failure'));
    const task = createTask();

    await expect(agent.runAgent(task, profile, 'prompt')).resolves.toBeDefined();
    expect(task.updateTask).toHaveBeenCalledWith({ state: DefaultTaskState.Interrupted });
    expect(agent.isRunning()).toBe(false);
  });
});

describe('Agent.runAgent explicit skill activation', () => {
  it.each(['caller', 'extension'])('adds disabled skills requested by the %s to context', async (source) => {
    const { agent, extensionManager } = createAgent();
    const task = createTask();
    const skillManager = { getEnabledSkills: vi.fn(async () => []) };
    const skillMessages: ContextMessage[] = [
      { id: 'skill-assistant', role: 'assistant', content: 'Skill activation' },
      { id: 'skill-result', role: 'tool', content: [] },
    ];
    task.getSkillManager = vi.fn(() => skillManager as unknown as ReturnType<Task['getSkillManager']>);
    task.createSkillMessages = vi.fn(async () => skillMessages);
    if (source === 'extension') {
      extensionManager.dispatchEvent.mockImplementation(async (_eventName: string, event: Record<string, unknown>) => ({
        ...event,
        skillsToActivate: ['disabled-skill'],
      }));
    }
    const args: RunAgentArgs = [
      task,
      profile,
      'prompt',
      'agent',
      undefined,
      undefined,
      undefined,
      undefined,
      true,
      undefined,
      undefined,
      source === 'caller' ? ['disabled-skill'] : undefined,
    ];

    await stopExpected(agent.runAgent(...args));

    expect(task.createSkillMessages).toHaveBeenCalledWith('disabled-skill');
    expect(skillManager.getEnabledSkills).not.toHaveBeenCalled();
    expect(task.addContextMessage).toHaveBeenNthCalledWith(1, expect.objectContaining({ role: 'user', content: 'prompt' }));
    expect(task.addContextMessage).toHaveBeenNthCalledWith(2, skillMessages[0]);
    expect(task.addContextMessage).toHaveBeenNthCalledWith(3, skillMessages[1]);
  });

  it('respects an extension clearing explicitly requested skills', async () => {
    const { agent, extensionManager } = createAgent();
    const task = createTask();
    task.createSkillMessages = vi.fn();
    extensionManager.dispatchEvent.mockImplementation(async (_eventName: string, event: Record<string, unknown>) => ({
      ...event,
      skillsToActivate: [],
    }));
    const args: RunAgentArgs = [task, profile, 'prompt', 'agent', undefined, undefined, undefined, undefined, true, undefined, undefined, ['skill']];

    await stopExpected(agent.runAgent(...args));

    expect(task.createSkillMessages).not.toHaveBeenCalled();
  });
});

describe('Agent execution engines', () => {
  const setup = () => {
    const { agent, extensionManager, modelManager } = createAgent();
    const task = createTask();
    const provider = { ...modelManager.getProviders()[0], extensionId: 'owner', executionEngine: 'sdk', engineOnly: true };
    modelManager.getProviders.mockReturnValue([provider]);
    const execute = vi.fn<ExecutionEngineDefinition['execute']>().mockResolvedValue({ status: 'completed', messages: [] });
    extensionManager.resolveExecutionEngine.mockReturnValue({ engine: { execute }, extension: { getTaskContext: () => ({ data: task.task }) } });
    return { agent, task, execute, extensionManager, modelManager };
  };

  it('publishes the prompt, skills and streamed results once and delivers real history to hooks and callers', async () => {
    const { agent, task, execute, extensionManager, modelManager } = setup();
    const skill: ContextMessage = { id: 'skill', role: 'assistant', content: 'Skill' };
    const reply: ContextMessage = { id: 'reply', role: 'assistant', content: 'Result' };
    vi.mocked(task.createSkillMessages).mockResolvedValue([skill]);
    execute.mockImplementation(async (request, context) => {
      expect(agent.isRunning()).toBe(true);
      expect(request).toMatchObject({ id: 'run', activatedSkills: [skill], model: profile.model, prompt: 'Hello' });
      await context.publishMessage(reply);
      return { status: 'completed', messages: [reply] };
    });
    const result = await agent.runAgent(
      task,
      profile,
      'Hello',
      'agent',
      { id: 'run', userMessageId: 'prompt' },
      [],
      [],
      undefined,
      true,
      undefined,
      undefined,
      ['test'],
    );
    expect(result.map((m) => m.id)).toEqual(['prompt', 'skill', 'reply']);
    expect(vi.mocked(task.addContextMessage).mock.calls.map(([m]) => m)).toEqual(result);
    expect(extensionManager.resolveExecutionEngine).toHaveBeenCalledWith(task, 'owner', 'sdk');
    expect(extensionManager.dispatchEvent).toHaveBeenLastCalledWith(
      'onAgentFinished',
      expect.objectContaining({ aborted: false, resultMessages: result }),
      task.project,
      task,
    );
    expect(modelManager.createLlm).not.toHaveBeenCalled();
    expect(agent.isRunning()).toBe(false);
  });

  it('supports a mode-owned engine without a profile and denies requests without a tool policy', async () => {
    const { agent, task, execute, extensionManager } = setup();
    extensionManager.getExecutionMode.mockReturnValue({ extensionId: 'mode-owner', mode: { executionEngine: 'runner' } });
    execute.mockImplementation(async (_request, context) => {
      const [approved] = await context.requestApproval('power---bash', {}, 'Execute?');
      expect(approved).toBe(false);
      return { status: 'completed', messages: [{ id: 'reply', role: 'assistant', content: 'Hello' }] };
    });
    const result = await agent.runAgent(task, null, null, 'custom', undefined, [], [], undefined, false);
    expect(result).toHaveLength(1);
    expect(extensionManager.resolveExecutionEngine).toHaveBeenCalledWith(task, 'mode-owner', 'runner');
    expect(task.addContextMessage).not.toHaveBeenCalled();
  });

  it('rejects conflicting engine-only providers even when both owners use the same local id', async () => {
    const { agent, task, execute, extensionManager } = setup();
    extensionManager.getExecutionMode.mockReturnValue({ extensionId: 'another-owner', mode: { executionEngine: 'sdk' } });
    await agent.runAgent(task, profile, 'Hello', 'custom');
    expect(execute).not.toHaveBeenCalled();
    expect(task.setLastRunError).toHaveBeenCalledWith(expect.stringContaining('cannot execute mode'));
    expect(task.updateTask).toHaveBeenCalledWith({ state: DefaultTaskState.Interrupted });
  });

  it('interrupts active runs, preserves partial messages and releases the controller', async () => {
    const { agent, task, execute, extensionManager } = setup();
    task.task.state = DefaultTaskState.InProgress;
    execute.mockImplementation(async ({ signal }, context) => {
      await context.publishMessage({ id: 'partial', role: 'assistant', content: 'Partial' });
      agent.interrupt();
      signal.throwIfAborted();
      throw new Error('Expected Stop to abort the engine');
    });
    const result = await agent.runAgent(task, profile, null);
    expect(result.map((m) => m.id)).toEqual(['partial']);
    expect(task.updateTask).toHaveBeenCalledWith({ state: DefaultTaskState.Interrupted });
    expect(task.setLastRunError).not.toHaveBeenCalled();
    expect(extensionManager.dispatchEvent).toHaveBeenLastCalledWith('onAgentFinished', expect.objectContaining({ aborted: true }), task.project, task);
    expect(agent.isRunning()).toBe(false);
  });

  it('reports engine failures without starting the native model', async () => {
    const { agent, task, execute, modelManager } = setup();
    execute.mockResolvedValue({ status: 'failed', messages: [], error: 'SDK unavailable' });
    await agent.runAgent(task, profile, 'Hello');
    expect(task.setLastRunError).toHaveBeenCalledWith('SDK unavailable');
    expect(task.updateTask).toHaveBeenCalledWith({ state: DefaultTaskState.Interrupted });
    expect(modelManager.createLlm).not.toHaveBeenCalled();
    expect(agent.isRunning()).toBe(false);
  });

  it('forwards reasoning overrides and exposes active tools lazily via context.getTools()', async () => {
    const { agent, task, execute, extensionManager } = setup();
    const toolset = { custom: { description: 'Custom tool', execute: vi.fn() } };
    const getAvailableTools = vi.spyOn(agent as unknown as { getAvailableTools: () => Promise<unknown> }, 'getAvailableTools').mockResolvedValue(toolset);
    extensionManager.dispatchEvent.mockImplementation(async (eventName, event) => {
      if (eventName === 'onAgentStarted') {
        const started = event as { modelCallSettings?: Record<string, unknown> };
        return { ...started, modelCallSettings: { ...started.modelCallSettings, reasoning: 'high' } };
      }
      return event;
    });
    execute.mockImplementation(async (request, context) => {
      expect(request.reasoning).toBe('high');
      const tools = await context.getTools();
      expect(Object.keys(tools)).toEqual(['custom']);
      await context.requestApproval('custom', {}, 'Run custom?');
      return { status: 'completed', messages: [] };
    });

    await agent.runAgent(task, profile, 'Hello');
    expect(getAvailableTools).toHaveBeenCalledTimes(1);
  });

  it('returns an empty toolset from context.getTools() when a mode-owned engine runs without a profile', async () => {
    const { agent, task, execute, extensionManager } = setup();
    extensionManager.getExecutionMode.mockReturnValue({ extensionId: 'mode-owner', mode: { executionEngine: 'runner' } });
    execute.mockImplementation(async (_request, context) => {
      expect(await context.getTools()).toEqual({});
      return { status: 'completed', messages: [] };
    });

    await agent.runAgent(task, null, null, 'custom', undefined, [], [], undefined, false);
    expect(execute).toHaveBeenCalledTimes(1);
  });
});
