import { describe, expect, it } from 'vitest';
import { CommandsData, CustomCommand, SkillDefinition, TaskData, TaskStateData } from '@common/types';

import {
  serializeCommandsForRest,
  serializeSkillsForRest,
  serializeTaskForRest,
  serializeTasksForRest,
  serializeTaskStateForRest,
} from '../payload-serializers';

describe('REST payload serializers', () => {
  it('strips server-only lastAgentProviderMetadata from TaskData without mutating the source', () => {
    const task: TaskData = {
      id: 'task-1',
      baseDir: '/project',
      name: 'Demo',
      aiderTotalCost: 0,
      agentTotalCost: 0.1,
      mainModel: 'claude',
      lastAgentProviderMetadata: { anthropic: { cacheCreationInputTokens: 1234 } },
    };

    const serialized = serializeTaskForRest(task);
    expect(serialized).not.toHaveProperty('lastAgentProviderMetadata');
    expect(serialized.name).toBe('Demo');
    expect(task.lastAgentProviderMetadata).toEqual({ anthropic: { cacheCreationInputTokens: 1234 } });
    expect(serializeTasksForRest([task])).toEqual([serialized]);
  });

  it('slims TaskStateData by filtering todo tools, removing nested subagent/aider transcripts, and omitting unused diff fields', () => {
    const state: TaskStateData = {
      workingMode: 'local',
      files: [{ path: 'src/index.ts' }],
      todoItems: [{ name: 'Step 1', completed: false }],
      question: null,
      queuedPrompts: [],
      messages: [
        {
          type: 'user',
          id: 'u1',
          baseDir: '/project',
          taskId: 'task-1',
          content: 'Fix bug',
        },
        {
          type: 'tool',
          id: 'todo-1',
          baseDir: '/project',
          taskId: 'task-1',
          serverName: 'todo',
          toolName: 'set_items',
          args: { items: [] },
          response: '"ok"',
          finished: true,
        },
        {
          type: 'tool',
          id: 'sub-1',
          baseDir: '/project',
          taskId: 'task-1',
          serverName: 'subagents',
          toolName: 'run_task',
          args: { prompt: 'Investigate' },
          response: JSON.stringify({
            messages: [{ role: 'assistant', content: 'huge nested transcript' }],
            promptContext: { id: 'p-1' },
          }),
          finished: true,
        },
        {
          type: 'tool',
          id: 'aider-1',
          baseDir: '/project',
          taskId: 'task-1',
          serverName: 'aider',
          toolName: 'run_prompt',
          args: { prompt: 'Edit file' },
          response: JSON.stringify({
            responses: [{ messageId: 'r1', content: 'huge aider output', diff: '+a' }],
            deniedReason: 'none',
          }),
          finished: true,
        },
        {
          type: 'response-completed',
          messageId: 'r1',
          baseDir: '/project',
          taskId: 'task-1',
          content: 'Done!',
          reasoning: 'Thought',
          diff: '+large diff',
          editedFiles: ['a.ts'],
          commitHash: 'abc',
          commitMessage: 'msg',
        },
      ],
    };

    const serialized = serializeTaskStateForRest(state);
    expect(serialized.messages).toHaveLength(4);
    expect(serialized.messages.find((m) => 'id' in m && m.id === 'todo-1')).toBeUndefined();

    const subTool = serialized.messages.find((m) => 'id' in m && m.id === 'sub-1') as { response?: string };
    expect(JSON.parse(subTool.response!)).toEqual({ promptContext: { id: 'p-1' } });

    const aiderTool = serialized.messages.find((m) => 'id' in m && m.id === 'aider-1') as { response?: string };
    expect(JSON.parse(aiderTool.response!)).toEqual({ deniedReason: 'none' });

    const responseMsg = serialized.messages.find((m) => 'messageId' in m && m.messageId === 'r1');
    expect(responseMsg).toEqual({
      type: 'response-completed',
      messageId: 'r1',
      baseDir: '/project',
      taskId: 'task-1',
      content: 'Done!',
      reasoning: 'Thought',
    });
  });

  it('strips template and execution-only fields from custom commands', () => {
    const customCommand: CustomCommand = {
      name: 'review',
      description: 'Review code',
      arguments: [{ description: 'target', required: false }],
      template: '# Huge prompt template markdown\n'.repeat(100),
      includeContext: true,
      skills: ['testing'],
    };
    const commandsData: CommandsData = {
      baseDir: '/project',
      customCommands: [customCommand],
      extensionCommands: [{ name: 'ext', description: 'Ext cmd', arguments: [] }],
    };

    const serialized = serializeCommandsForRest(commandsData);
    expect(serialized.customCommands).toEqual([
      {
        name: 'review',
        description: 'Review code',
        arguments: [{ description: 'target', required: false }],
      },
    ]);
    expect(serialized.extensionCommands).toEqual([{ name: 'ext', description: 'Ext cmd', arguments: [] }]);
  });

  it('strips inline content from skills while keeping metadata', () => {
    const skills: SkillDefinition[] = [
      {
        name: 'writing-tests',
        description: 'Guide for tests',
        location: 'project',
        dirPath: '/project/.aider-desk/skills/writing-tests',
        content: '# Huge SKILL.md body\n'.repeat(50),
        activated: true,
      },
    ];

    const serialized = serializeSkillsForRest(skills);
    expect(serialized).toEqual([
      {
        name: 'writing-tests',
        description: 'Guide for tests',
        location: 'project',
        dirPath: '/project/.aider-desk/skills/writing-tests',
        activated: true,
      },
    ]);
  });
});
