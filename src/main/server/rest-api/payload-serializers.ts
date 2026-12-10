import { AIDER_TOOL_GROUP_NAME, AIDER_TOOL_RUN_PROMPT, SUBAGENTS_TOOL_GROUP_NAME, SUBAGENTS_TOOL_RUN_TASK, TODO_TOOL_GROUP_NAME } from '@common/tools';
import { Command, CommandsData, ResponseCompletedData, SkillDefinition, TaskData, TaskStateData, ToolData } from '@common/types';

export const serializeTaskForRest = (task: TaskData): TaskData => {
  if (!('lastAgentProviderMetadata' in task) || task.lastAgentProviderMetadata === undefined) {
    return task;
  }
  const rest = { ...task };
  delete rest.lastAgentProviderMetadata;
  return rest;
};

export const serializeTasksForRest = (tasks: TaskData[]): TaskData[] => {
  return tasks.map(serializeTaskForRest);
};

const stripNestedFieldFromToolResponse = (response: string, nestedKey: 'messages' | 'responses'): string => {
  try {
    const parsed = JSON.parse(response);
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) && nestedKey in parsed) {
      const rest = { ...(parsed as Record<string, unknown>) };
      delete rest[nestedKey];
      return JSON.stringify(Object.keys(rest).length > 0 ? rest : { completed: true });
    }
  } catch {
    // Preserve non-JSON responses untouched
  }
  return response;
};

const serializeToolMessageForRest = (message: ToolData): ToolData => {
  if (!message.response) {
    return message;
  }

  if (message.serverName === SUBAGENTS_TOOL_GROUP_NAME && message.toolName === SUBAGENTS_TOOL_RUN_TASK) {
    return {
      ...message,
      response: stripNestedFieldFromToolResponse(message.response, 'messages'),
    };
  }

  if (message.serverName === AIDER_TOOL_GROUP_NAME && message.toolName === AIDER_TOOL_RUN_PROMPT) {
    return {
      ...message,
      response: stripNestedFieldFromToolResponse(message.response, 'responses'),
    };
  }

  return message;
};

const serializeResponseCompletedForRest = (message: ResponseCompletedData): ResponseCompletedData => {
  if (message.diff === undefined && message.editedFiles === undefined && message.commitHash === undefined && message.commitMessage === undefined) {
    return message;
  }

  const rest = { ...message };
  delete rest.diff;
  delete rest.editedFiles;
  delete rest.commitHash;
  delete rest.commitMessage;
  return rest;
};

export const serializeTaskStateForRest = (state: TaskStateData): TaskStateData => {
  const messages: TaskStateData['messages'] = [];

  for (const message of state.messages) {
    if ('type' in message && message.type === 'tool') {
      if (message.serverName === TODO_TOOL_GROUP_NAME) {
        continue;
      }
      messages.push(serializeToolMessageForRest(message));
    } else if ('type' in message && message.type === 'response-completed') {
      messages.push(serializeResponseCompletedForRest(message));
    } else {
      messages.push(message);
    }
  }

  return {
    ...state,
    messages,
  };
};

const serializeCommandForRest = (command: Command): Command => ({
  name: command.name,
  description: command.description,
  arguments: command.arguments,
});

export const serializeCommandsForRest = (commandsData: CommandsData): CommandsData => ({
  baseDir: commandsData.baseDir,
  extensionCommands: commandsData.extensionCommands.map(serializeCommandForRest),
  customCommands: commandsData.customCommands.map(serializeCommandForRest),
});

export const serializeSkillsForRest = (skills: SkillDefinition[]): SkillDefinition[] =>
  skills.map((skill) => {
    if (!('content' in skill) || skill.content === undefined) {
      return skill;
    }
    const rest = { ...skill };
    delete rest.content;
    return rest;
  });
