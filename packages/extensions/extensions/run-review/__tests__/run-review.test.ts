import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ExtensionContext, ProjectContext } from '@aiderdesk/extensions';

import RunReview from '../index';
import { DEFAULT_REVIEW_PROMPT, defaultConfig, loadConfig, saveConfig } from '../config';

vi.mock('@aiderdesk/extensions', () => import('../../../src/runtime'));
vi.mock('../config', { spy: true });

const roots: string[] = [];
afterEach(() => {
  vi.resetAllMocks();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const setup = (worktree = false) => {
  const root = mkdtempSync(join(process.cwd(), '.run-review-test-'));
  roots.push(root);
  const baseDir = join(root, 'project');
  mkdirSync(baseDir);
  const git = (...args: string[]) => execFileSync('git', args, { cwd: baseDir, stdio: 'pipe' });
  git('init', '-b', 'main');
  writeFileSync(join(baseDir, 'tracked'), 'original');
  git('add', 'tracked');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', 'base');
  const dir = worktree ? join(root, 'tree') : baseDir;
  if (worktree) git('worktree', 'add', '-b', 'feature', dir);
  writeFileSync(join(dir, 'tracked'), 'staged');
  git('-C', dir, 'add', 'tracked');
  writeFileSync(join(dir, 'tracked'), 'unstaged');
  writeFileSync(join(dir, 'extra'), 'untracked');

  const parent = {
    data: {
      id: 'parent',
      baseDir,
      name: 'Search',
      state: 'READY_FOR_REVIEW',
      autonomyMode: 'guided',
      workingMode: worktree ? 'worktree' : 'local',
      worktree: worktree ? { path: dir, baseBranch: 'main' } : undefined,
    },
    getTaskDir: () => dir,
    getContextMessages: vi.fn(async () => [
      { role: 'user', content: [{ type: 'text', text: 'Add case-insensitive search' }] },
      { role: 'assistant', content: 'implementation transcript' },
      { role: 'user', content: 'Follow-up tweak at the end' },
    ]),
    getTaskAgentProfile: async () => ({
      id: 'coder',
      provider: 'local',
      model: 'task-model',
    }),
    addLogMessage: vi.fn(),
  };
  const child = {
    data: {
      id: 'child',
      baseDir,
      parentId: 'parent',
      workingMode: parent.data.workingMode,
      worktree: parent.data.worktree,
      autonomyMode: 'autonomous',
    },
    getTaskDir: () => child.data.worktree?.path ?? baseDir,
    runPrompt: vi.fn().mockResolvedValue([{ role: 'assistant', content: 'Finding' }]),
    updateTask: vi.fn(async (fields) => Object.assign(child.data, fields)),
    addLogMessage: vi.fn(),
    runCustomCommand: vi.fn(),
  };
  const project = {
    baseDir,
    createTask: vi.fn(async () => child.data),
    getTask: () => child,
    getAgentProfiles: vi.fn(() => [
      { id: 'reviewer', name: 'Reviewer' },
      { id: 'project-reviewer', name: 'Project Reviewer', provider: 'anthropic', model: 'claude-sonnet' },
    ]),
    getCommands: () => ({
      extensionCommands: [{ name: 'workflow', arguments: [{ required: true }] }],
      customCommands: [{ name: 'run-dev', arguments: [] }],
    }),
  };
  const context = {
    getProjectContext: () => project,
    getProjectDir: () => baseDir,
    getTaskContext: () => parent,
    triggerUIDataRefresh: vi.fn(),
  } as unknown as ExtensionContext;
  const extension = new RunReview();
  const execute = (action = 'run', ...args: unknown[]) => extension.executeUIExtensionAction('run-review-actions', action, args, context);
  return {
    extension,
    execute,
    context,
    project,
    child,
    parent,
    dir,
    git,
    root,
  };
};

const setupChild = () => {
  const parentTask = {
    data: { id: 'parent', baseDir: '/project', name: 'Search', state: 'READY_FOR_REVIEW' },
    runPrompt: vi.fn().mockResolvedValue([]),
    addLogMessage: vi.fn(),
  };
  const child = {
    data: {
      id: 'child',
      baseDir: '/project',
      parentId: 'parent',
      name: 'Review: Search',
      state: 'READY_FOR_IMPLEMENTATION',
      metadata: { runReview: true },
    },
    getContextMessages: vi.fn(async () => [
      { role: 'user', content: 'Review the changes.' },
      {
        role: 'assistant',
        content:
          '## Findings\n\n- [Critical] Crash on empty input in src/search.ts:12\n- [High] Missing regression test for casing in src/search.ts:40\n  Detail line for the missing test\n- [Low] Typo in README',
      },
    ]),
    addLogMessage: vi.fn(),
  };
  const project = {
    baseDir: '/project',
    getAgentProfiles: vi.fn(() => []),
    getTask: vi.fn((id: string) => (id === 'parent' ? parentTask : null)),
  };
  const context = {
    getProjectContext: () => project,
    getProjectDir: () => '/project',
    getTaskContext: () => child,
    triggerUIDataRefresh: vi.fn(),
  } as unknown as ExtensionContext;
  const extension = new RunReview();
  const execute = (action: string, ...args: unknown[]) => extension.executeUIExtensionAction('run-review-actions', action, args, context);
  return { extension, execute, context, project, child, parentTask };
};

describe('Run review', () => {
  it.each([false, true])('reviews the exact dirty checkout in autonomous mode using the first user prompt (worktree: %s)', async (worktree) => {
    const { project, child, parent, execute, git } = setup(worktree);
    expect(await execute()).toEqual({ taskId: 'child' });
    expect(child.updateTask).toHaveBeenCalledWith(expect.objectContaining({ metadata: { runReview: true } }));
    expect(child.data.metadata).toEqual({ runReview: true });
    expect(project.createTask).toHaveBeenCalledWith({
      parentId: 'parent',
      name: 'Review: Search',
      activate: true,
      addInitialContextFiles: false,
      autonomyMode: 'autonomous',
      agentProfileId: 'reviewer',
      provider: 'local',
      model: 'task-model',
    });
    const [prompt, mode] = child.runPrompt.mock.calls[0];
    expect(mode).toBe('agent');
    expect(prompt).toContain(DEFAULT_REVIEW_PROMPT);
    expect(prompt).toContain('Task: Search');
    expect(prompt).toContain('Add case-insensitive search');
    expect(prompt).not.toContain('Follow-up tweak at the end');
    expect(prompt).not.toContain('implementation transcript');
    if (worktree) {
      expect(prompt).toContain('Base branch: main');
      expect(readFileSync(join(project.baseDir, 'tracked'), 'utf8')).toBe('original');
    }
    expect(git('-C', child.getTaskDir(), 'show', ':tracked').toString()).toBe('staged');
    expect(readFileSync(join(child.getTaskDir(), 'tracked'), 'utf8')).toBe('unstaged');
    expect(readFileSync(join(child.getTaskDir(), 'extra'), 'utf8')).toBe('untracked');
    expect(parent.data.state).toBe('READY_FOR_REVIEW');
  });

  it('uses configured default action profile, model override, and custom prompt', async () => {
    const { project, child, execute } = setup();
    vi.mocked(loadConfig).mockReturnValue({
      ...defaultConfig(),
      defaultAction: {
        agentProfileId: 'project-reviewer',
        modelId: 'openrouter/anthropic/claude-sonnet-4',
        prompt: 'Check security and error handling only.',
      },
    });
    expect(await execute()).toEqual({ taskId: 'child' });
    expect(project.createTask).toHaveBeenCalledWith(
      expect.objectContaining({
        agentProfileId: 'project-reviewer',
        provider: 'openrouter',
        model: 'anthropic/claude-sonnet-4',
        autonomyMode: 'autonomous',
      }),
    );
    expect(child.runPrompt).toHaveBeenCalledWith(expect.stringContaining('Check security and error handling only.'), 'agent');
  });

  it('supports per-action model, profile override, and /skill: commands', async () => {
    const { project, child, execute } = setup();
    vi.mocked(loadConfig).mockReturnValue({
      defaultAction: {
        agentProfileId: 'reviewer',
        modelId: 'openai/gpt-5',
        prompt: DEFAULT_REVIEW_PROMPT,
      },
      actions: [
        {
          label: 'Skill review',
          agentProfileId: 'project-reviewer',
          modelId: 'anthropic/claude-opus-4',
          prompt: '/skill:aider-desk-review',
        },
      ],
    });
    expect(await execute('run', 0, '/skill:aider-desk-review')).toEqual({ taskId: 'child' });
    expect(project.createTask).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Skill review: Search',
        agentProfileId: 'project-reviewer',
        provider: 'anthropic',
        model: 'claude-opus-4',
      }),
    );
    expect(child.runCustomCommand).not.toHaveBeenCalled();
    expect(child.runPrompt).toHaveBeenCalledWith('/skill:aider-desk-review', 'agent');
  });

  it('falls back from action model to default action model and then profile model', async () => {
    const { project, execute } = setup();
    vi.mocked(loadConfig).mockReturnValue({
      defaultAction: {
        agentProfileId: 'project-reviewer',
        modelId: '',
        prompt: DEFAULT_REVIEW_PROMPT,
      },
      actions: [
        {
          label: 'Coverage',
          agentProfileId: '',
          modelId: '',
          prompt: 'Look for missing test cases',
        },
      ],
    });
    expect(await execute('run', 0, 'Look for missing test cases')).toEqual({ taskId: 'child' });
    expect(project.createTask).toHaveBeenCalledWith(
      expect.objectContaining({
        agentProfileId: 'project-reviewer',
        provider: 'anthropic',
        model: 'claude-sonnet',
      }),
    );
  });

  it('refuses to dispatch if the child is not autonomous or has another parent', async () => {
    const { child, execute } = setup();
    child.data.autonomyMode = 'manual';
    expect(await execute()).toHaveProperty('error');
    child.data.autonomyMode = 'autonomous';
    child.data.parentId = 'other';
    expect(await execute()).toHaveProperty('error');
    expect(child.runPrompt).not.toHaveBeenCalled();
  });

  it('does not auto-run, refuses stale tasks, and guards double clicks', async () => {
    const { execute, extension, parent, project, context } = setup();
    expect(extension.getUIComponents().map((component) => component.placement)).toEqual(['task-state-actions']);
    await extension.getUIExtensionData('', context);
    parent.data.state = 'DONE';
    expect(await execute()).toHaveProperty('error');
    expect(project.createTask).not.toHaveBeenCalled();
    parent.data.state = 'READY_FOR_REVIEW';
    const results = await Promise.all([execute(), execute()]);
    expect(results[1]).toHaveProperty('error');
    expect(project.createTask).toHaveBeenCalledOnce();
  });

  it('never runs in the main project when the worktree is missing or not inherited', async () => {
    const { child, dir, execute, project } = setup(true);
    child.data.worktree = undefined;
    expect(await execute()).toHaveProperty('error');
    expect(child.runPrompt).not.toHaveBeenCalled();
    rmSync(dir, { recursive: true });
    expect(await execute()).toHaveProperty('error');
    expect(project.createTask).toHaveBeenCalledOnce();
  });

  it('surfaces failures and releases the run lock for retry', async () => {
    const { project, child, execute } = setup();
    project.getAgentProfiles.mockReturnValueOnce([]);
    expect(await execute()).toHaveProperty('error');
    expect(project.createTask).not.toHaveBeenCalled();
    child.runPrompt.mockRejectedValueOnce(new Error('Model unavailable'));
    expect(await execute()).toEqual({ error: 'Model unavailable' });
    expect(child.addLogMessage).toHaveBeenCalledWith('error', expect.stringContaining('Model unavailable'), true);
    child.runPrompt.mockResolvedValueOnce([]);
    await execute();
    expect(child.addLogMessage).toHaveBeenCalledWith('warning', expect.stringContaining('without a report'), true);
  });

  it('isolates per-project config, allows /skill: and unregistered commands, and loads legacy configs', () => {
    const { root, project, context } = setup();
    const path = join(root, 'config.json');
    const saved = saveConfig(path, context.getProjectContext(), {
      defaultAction: {
        agentProfileId: 'project-reviewer',
        modelId: 'anthropic/claude-sonnet',
        prompt: 'Custom prompt',
      },
      actions: [
        { label: 'Skill', agentProfileId: '', modelId: 'openai/gpt-5', prompt: '/skill:aider-desk-review' },
        { label: 'Custom', agentProfileId: '', modelId: '', prompt: '/unregistered-command arg1' },
      ],
    });
    const other = {
      ...project,
      baseDir: '/other',
    } as unknown as ProjectContext;
    saveConfig(path, other, { actions: [] });
    expect(loadConfig(path, project.baseDir)).toEqual(saved);
    expect(loadConfig(path, other.baseDir)).toEqual(defaultConfig());
    expect(() => saveConfig(path, other, { defaultAction: { agentProfileId: 'missing', modelId: '', prompt: 'Hi' } })).toThrow(/Unknown agent profile/);
    expect(() => saveConfig(path, other, { defaultAction: { agentProfileId: 'reviewer', modelId: 'invalid', prompt: 'Hi' } })).toThrow(/Invalid model format/);

    // Backward compatibility with legacy config shape
    writeFileSync(
      path,
      JSON.stringify({
        [project.baseDir]: {
          agentProfileId: 'project-reviewer',
          modelId: 'anthropic/claude-sonnet',
          prompt: 'Legacy prompt',
          actions: [{ label: 'Legacy', action: '/run-dev' }],
        },
      }),
    );
    expect(loadConfig(path, project.baseDir)).toEqual({
      defaultAction: {
        agentProfileId: 'project-reviewer',
        modelId: 'anthropic/claude-sonnet',
        prompt: 'Legacy prompt',
      },
      actions: [{ label: 'Legacy', agentProfileId: '', modelId: '', prompt: '/run-dev' }],
    });
  });

  it('upgrades stored legacy default prompts to the current default and keeps custom prompts', () => {
    const { root, project } = setup();
    const path = join(root, 'config.json');
    const legacy = 'Review the changes in this checkout against the task request. Look for correctness issues, regressions, edge cases, and missing tests. Report concrete findings in severity order with file and line references. Do not edit files.';
    writeFileSync(
      path,
      JSON.stringify({
        [project.baseDir]: {
          defaultAction: { agentProfileId: 'reviewer', modelId: '', prompt: legacy },
          actions: [
            { label: 'Old default', agentProfileId: '', modelId: '', prompt: legacy },
            { label: 'Custom', agentProfileId: '', modelId: '', prompt: 'Check security only.' },
          ],
        },
      }),
    );
    expect(loadConfig(path, project.baseDir)).toEqual({
      defaultAction: { agentProfileId: 'reviewer', modelId: '', prompt: DEFAULT_REVIEW_PROMPT },
      actions: [
        { label: 'Old default', agentProfileId: '', modelId: '', prompt: DEFAULT_REVIEW_PROMPT },
        { label: 'Custom', agentProfileId: '', modelId: '', prompt: 'Check security only.' },
      ],
    });
  });

  it('returns project agent profiles from getConfigData', async () => {
    const { extension, context } = setup();
    const data = await extension.getConfigData(context);
    expect(data.agentProfiles).toEqual([
      { id: 'reviewer', name: 'Reviewer' },
      { id: 'project-reviewer', name: 'Project Reviewer' },
    ]);
    expect(data.defaultAction.agentProfileId).toBe('reviewer');
    expect(data.defaultAction.prompt).toBe(DEFAULT_REVIEW_PROMPT);
  });

  it('rejects stale actions and dispatches registered commands only to the child', async () => {
    const { child, parent, project, execute } = setup(true);
    const actions = [
      { label: 'Workflow', agentProfileId: '', modelId: '', prompt: '/workflow verify' },
      { label: 'Broken', agentProfileId: '', modelId: '', prompt: '/workflow' },
    ];
    vi.mocked(loadConfig).mockReturnValue({ ...defaultConfig(), actions });
    expect(await execute('run', 0, '/run-dev')).toHaveProperty('error');
    expect(await execute('run', 1, '/workflow')).toHaveProperty('error');
    expect(project.createTask).not.toHaveBeenCalled();
    await execute('run', 0, '/workflow verify');
    expect(child.runCustomCommand).toHaveBeenCalledWith('workflow', ['verify'], 'agent');
    expect(parent.getContextMessages).not.toHaveBeenCalled();
    expect(child.runPrompt).not.toHaveBeenCalled();
  });
});

describe('Send findings', () => {
  it('sends the whole report to the parent and runs its agent', async () => {
    const { execute, parentTask } = setupChild();
    expect(await execute('send-findings', 'all')).toEqual({ sent: true, findings: 3 });
    const [prompt, mode] = parentTask.runPrompt.mock.calls[0];
    expect(mode).toBe('agent');
    expect(prompt).toContain('Review findings from the "Review: Search" review task');
    expect(prompt).toContain('[Critical] Crash on empty input in src/search.ts:12');
    expect(prompt).toContain('[Low] Typo in README');
    expect(prompt).toContain('Address these findings, or explain why each one does not apply.');
  });

  it.each([
    ['Critical', ['[Critical]'], ['[High]', '[Low]']],
    ['High', ['[Critical]', '[High]'], ['[Low]']],
    ['Low', ['[Critical]', '[High]', '[Low]'], []],
  ])('filters findings by minimum severity (%s and above)', async (filter, included, excluded) => {
    const { execute, parentTask } = setupChild();
    expect(await execute('send-findings', filter)).toEqual({ sent: true, findings: included.length });
    const [prompt] = parentTask.runPrompt.mock.calls[0];
    expect(prompt).toContain(`severity ${filter} and above`);
    for (const part of included) expect(prompt).toContain(part);
    for (const part of excluded) expect(prompt).not.toContain(part);
  });

  it('falls back to all findings for unknown filters and rejects missing parents, empty reports, and non-review tasks', async () => {
    const { execute, project, child, parentTask } = setupChild();
    expect(await execute('send-findings', 'Bogus')).toEqual({ sent: true, findings: 3 });
    project.getTask.mockReturnValueOnce(null);
    expect(await execute('send-findings', 'High')).toHaveProperty('error');
    child.getContextMessages.mockResolvedValueOnce([]);
    expect(await execute('send-findings', 'all')).toHaveProperty('error');
    child.data.metadata = {};
    expect(await execute('send-findings', 'all')).toHaveProperty('error');
    expect(parentTask.runPrompt).toHaveBeenCalledTimes(1);
  });

  it('rejects severity filters when the report has no tagged findings', async () => {
    const { execute, child, parentTask } = setupChild();
    child.getContextMessages.mockResolvedValue([{ role: 'assistant', content: 'No issues found.' }]);
    expect(await execute('send-findings', 'High')).toHaveProperty('error');
    expect(await execute('send-findings', 'all')).toEqual({ sent: true, findings: 0 });
    expect(parentTask.runPrompt).toHaveBeenCalledTimes(1);
  });

  it('exposes the reviewed parent and detected severities to the UI', async () => {
    const { extension, context, project } = setupChild();
    const data = await extension.getUIExtensionData('run-review-actions', context);
    expect(data.reviewOf).toEqual({
      parentTaskId: 'parent',
      parentName: 'Search',
      parentState: 'READY_FOR_REVIEW',
      severityCounts: { Critical: 1, High: 1, Low: 1 },
    });
    project.getTask.mockReturnValueOnce(null);
    const missing = await extension.getUIExtensionData('run-review-actions', context);
    expect(missing.reviewOf).toEqual({ parentTaskId: 'parent', parentName: '', parentState: '', severityCounts: {} });
  });

  it('returns plain config data for tasks that are not review children', async () => {
    const { extension, context } = setup();
    const data = await extension.getUIExtensionData('run-review-actions', context);
    expect(data.reviewOf).toBeUndefined();
  });
});
