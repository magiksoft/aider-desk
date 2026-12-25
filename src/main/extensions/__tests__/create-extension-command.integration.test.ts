import { mkdir, mkdtemp, readFile, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { simpleGit } from 'simple-git';
import { loadFront } from 'yaml-front-matter';

import { ExtensionManager } from '../extension-manager';
import { deregisterExtensionResolveHooks } from '../extension-module-hooks';

import type { Project } from '@/project';
import type { Store } from '@/store';
import type { ModelManager } from '@/models';
import type { EventManager } from '@/events';
import type { TelemetryManager } from '@/telemetry';
import type { MemoryManager } from '@/memory/memory-manager';

import { CustomCommandManager } from '@/custom-commands/custom-command-manager';
import { Task } from '@/task/task';

vi.unmock('fs');
vi.unmock('path');
vi.mock('@/logger', () => ({ default: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/constants', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/constants')>()),
  AIDER_DESK_EXTENSION_JITI_CACHE_DIR: false,
}));

const skillDir = join(process.cwd(), 'resources/skills/create-extension');
const readTemplate = () => readFile(join(skillDir, 'assets/templates/show-title.ts.template'), 'utf8');

it('exposes the tested command directly in the built-in skill without additional reads', async () => {
  const skill = loadFront(await readFile(join(skillDir, 'SKILL.md'), 'utf8'));
  expect(skill.name).toBe('create-extension');
  expect(skill.description).toMatch(/reusable project/i);
  expect(skill.__content).toContain(await readTemplate());
});

describe('create-extension project command', () => {
  const store = { getSettings: () => ({ extensions: { disabled: [] } }) } as unknown as Store;
  const events = {} as EventManager;
  let root: string;
  let project: Project;
  let extensions: ExtensionManager;
  let commands: CustomCommandManager;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'aiderdesk-command-'));
    project = { baseDir: join(root, 'project'), addToInputHistory: vi.fn() } as unknown as Project;
    await mkdir(join(project.baseDir, '.aider-desk/extensions'), { recursive: true });
    extensions = new ExtensionManager(store, {} as ModelManager, events, {} as TelemetryManager, {} as MemoryManager);
    commands = new CustomCommandManager(project, events, extensions, store);
  });

  afterEach(async () => {
    await extensions.stopProjectWatcher(project.baseDir);
    deregisterExtensionResolveHooks();
    await rm(root, { recursive: true, force: true });
  });

  const install = async (source: string) => {
    await writeFile(join(project.baseDir, '.aider-desk/extensions/show-title.ts'), source);
    await extensions.reloadProjectExtensions(project);
  };

  const run = async (id: string, worktree?: string) => {
    const inference = vi.fn();
    const addLogMessage = vi.fn();
    const task: Task = Object.assign(Object.create(Task.prototype), {
      project,
      taskId: id,
      task: { id, worktree: worktree ? { path: worktree } : undefined },
      extensionManager: extensions,
      customCommandManager: commands,
      telemetryManager: { captureCustomCommand: vi.fn() },
      agent: { isRunning: () => false, run: inference },
      runPrompt: inference,
      runPromptInAgent: inference,
      generateText: inference,
      generateObject: inference,
      generateTextFromContext: inference,
      generateObjectFromContext: inference,
      addLogMessage,
    });
    await task.runCustomCommand('show-title', []);
    expect(inference).not.toHaveBeenCalled();
    expect(addLogMessage).toHaveBeenCalledOnce();
    return addLogMessage.mock.calls[0].slice(0, 2);
  };

  it('advertises only in this project and reads each invoking task’s checkout without inference', async () => {
    const worktree = join(root, 'worktree');
    const git = simpleGit(project.baseDir).env({ PATH: process.env.PATH, HOME: root });
    await git.init();
    await git.addConfig('user.name', 'Test');
    await git.addConfig('user.email', 'test@example.invalid');
    await writeFile(join(project.baseDir, 'index.html'), '<title>alpha</title>');
    await git.add('index.html');
    await git.commit('Initial title');
    await git.raw(['worktree', 'add', '--detach', worktree, 'HEAD']);
    await writeFile(join(worktree, 'index.html'), '<TITLE lang="en">\n beta \n</TITLE>');

    await install(await readTemplate());
    expect(commands.getAllCommands().extensionCommands).toEqual([{ name: 'show-title', description: 'Print the title from index.html', arguments: [] }]);
    expect(extensions.getCommands({ baseDir: join(root, 'unrelated') } as Project)).toEqual([]);
    expect(await run('first')).toEqual(['info', 'alpha']);
    expect(await run('second', worktree)).toEqual(['info', 'beta']);
  });

  it('reports an unreadable file and a missing title in the invoking task', async () => {
    await install(await readTemplate());
    expect(await run('missing')).toEqual(['error', expect.stringContaining('index.html')]);
    await writeFile(join(project.baseDir, 'index.html'), '<h1>Not a title</h1>');
    expect(await run('untitled')).toEqual(['warning', expect.stringContaining('<title>')]);
  });

  it('excludes invalid commands from autocomplete and dispatch even with an onCommandExecuted hook', async () => {
    await install(`export default class InvalidCommands {
      static metadata = { name: 'Invalid', version: '1.0.0' };
      async onCommandExecuted() {}
      getCommands() {
        return [
          { name: 'show-title', description: 'No execute' },
          { name: '/bad', description: 'Leading slash', async execute() {} },
          { name: 'blank', description: '  ', async execute() {} },
          { name: 'bad-args', description: 'Wrong arguments', arguments: {}, async execute() {} },
          { name: 'valid', description: 'Still available', async execute() {} },
        ];
      }
    }`);
    expect(commands.getAllCommands().extensionCommands.map(({ name }) => name)).toEqual(['valid']);
    await expect(extensions.executeCommand('show-title', [], project)).rejects.toThrow("Extension command 'show-title' not found");
  });
});
