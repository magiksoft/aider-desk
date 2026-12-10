import {
  POWER_TOOL_BASH,
  POWER_TOOL_FILE_EDIT,
  POWER_TOOL_FILE_WRITE,
  POWER_TOOL_GROUP_NAME,
  SUBAGENTS_TOOL_GROUP_NAME,
  SUBAGENTS_TOOL_RUN_TASK,
  TODO_TOOL_GROUP_NAME,
  TOOL_GROUP_NAME_SEPARATOR,
} from '@common/tools';
import { ToolInputArgsDelta } from '@common/types';
import { isEqual } from 'lodash';

import { safeStringifyToolOutput } from '@/agent/utils';

const STREAMING_ARG_TOOLS = new Set([
  `${POWER_TOOL_GROUP_NAME}${TOOL_GROUP_NAME_SEPARATOR}${POWER_TOOL_FILE_WRITE}`,
  `${POWER_TOOL_GROUP_NAME}${TOOL_GROUP_NAME_SEPARATOR}${POWER_TOOL_FILE_EDIT}`,
  `${POWER_TOOL_GROUP_NAME}${TOOL_GROUP_NAME_SEPARATOR}${POWER_TOOL_BASH}`,
]);

export const shouldIgnoreToolInput = (serverName: string): boolean => {
  return serverName === TODO_TOOL_GROUP_NAME;
};

export const shouldStreamToolInputArgs = (serverName: string, toolName: string): boolean => {
  return STREAMING_ARG_TOOLS.has(`${serverName}${TOOL_GROUP_NAME_SEPARATOR}${toolName}`);
};

export const computeToolInputArgsDelta = (previous: Record<string, unknown>, next: Record<string, unknown>): ToolInputArgsDelta | null => {
  const set: Record<string, unknown> = {};
  const append: Record<string, string> = {};
  let hasSet = false;
  let hasAppend = false;

  for (const [key, nextVal] of Object.entries(next)) {
    const prevVal = previous[key];
    if (typeof prevVal === 'string' && typeof nextVal === 'string' && nextVal.startsWith(prevVal)) {
      if (nextVal.length > prevVal.length) {
        append[key] = nextVal.slice(prevVal.length);
        hasAppend = true;
      }
    } else if (!isEqual(prevVal, nextVal)) {
      set[key] = nextVal;
      hasSet = true;
    }
  }

  if (!hasSet && !hasAppend) {
    return null;
  }

  return {
    ...(hasSet ? { set } : {}),
    ...(hasAppend ? { append } : {}),
  };
};

/**
 * Formats a tool output for UI delivery (Socket.IO / IPC).
 * Strips nested `messages` from `subagents---run_task` outputs since subagent
 * messages are already streamed live and never rendered from the parent tool result.
 */
export const formatToolOutputForUI = (serverName: string, toolName: string, output: unknown): string | undefined => {
  if (
    serverName === SUBAGENTS_TOOL_GROUP_NAME &&
    toolName === SUBAGENTS_TOOL_RUN_TASK &&
    output !== null &&
    typeof output === 'object' &&
    !Array.isArray(output) &&
    'messages' in output
  ) {
    const rest = { ...(output as Record<string, unknown>) };
    delete rest.messages;
    const summary = Object.keys(rest).length > 0 ? rest : { completed: true };
    return safeStringifyToolOutput(summary);
  }

  return safeStringifyToolOutput(output);
};
