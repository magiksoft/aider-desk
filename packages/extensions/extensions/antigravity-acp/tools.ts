import { isRecord, powerTools } from '@aiderdesk/acp-client';

import type { AcpToolCall, AcpToolMapper, MappedTool } from '@aiderdesk/acp-client';

const nativeTool = (call: AcpToolCall): MappedTool | MappedTool[] | undefined => {
  const args = call.rawInput;
  if (!isRecord(args)) {
    return;
  }
  if (
    call.name === 'run_command' &&
    call.kind === 'execute' &&
    typeof args.CommandLine === 'string' &&
    args.CommandLine.trim() &&
    (args.Cwd === undefined || typeof args.Cwd === 'string')
  ) {
    return powerTools.bash(args.CommandLine, args.Cwd);
  }
  if (typeof args.Path !== 'string' || !args.Path.trim()) {
    return;
  }
  if (call.name === 'read_file' && call.kind === 'read') {
    return powerTools.read(args.Path);
  }
  if (call.kind !== 'edit') {
    return;
  }
  if (call.name === 'write_file' && typeof args.Content === 'string') {
    return powerTools.write(args.Path, args.Content);
  }
  if (call.name !== 'edit_file') {
    return;
  }
  const batch = 'Edits' in args;
  if (batch && ('Target' in args || 'Replacement' in args)) {
    return;
  }
  const edits = batch ? args.Edits : [args];
  if (!Array.isArray(edits) || !edits.length) {
    return;
  }
  const mapped: MappedTool[] = [];
  for (const edit of edits) {
    if (!isRecord(edit) || typeof edit.Target !== 'string' || !edit.Target || typeof edit.Replacement !== 'string') {
      return;
    }
    if (batch && Object.keys(edit).some((key) => key !== 'Target' && key !== 'Replacement')) {
      return;
    }
    mapped.push(powerTools.edit(args.Path, edit.Target, edit.Replacement));
  }
  return mapped.length === 1 ? mapped[0] : mapped;
};

export const antigravityTools: AcpToolMapper = {
  mapTool: (call) => {
    const mapped = nativeTool(call);
    // One native batch has one result. Let the client show its complete diff or the original input.
    return Array.isArray(mapped) ? undefined : mapped;
  },
  mapApproval: nativeTool,
  mapResult: (call) => {
    const output = call.rawOutput;
    if (call.name === 'read_file' && call.status === 'completed' && typeof output === 'string' && /^Showing lines \d+-\d+ of \d+\r?\n/.test(output)) {
      return output.slice(output.indexOf('\n') + 1).replace(/^\d+: /gm, '');
    }
    if (call.name === 'run_command' && isRecord(output) && typeof output.output === 'string' && typeof output.exit_code === 'number') {
      return { stdout: output.output.replace(/^Command exited with code -?\d+\.\r?\n\r?\nCommand output:\r?\n/, ''), stderr: '', exitCode: output.exit_code };
    }
    return;
  },
  mapMcp: (call) => {
    const args = call.rawInput;
    if (call.name === 'call_mcp_tool' && isRecord(args) && args.ServerName === 'aiderdesk' && typeof args.ToolName === 'string' && isRecord(args.Arguments)) {
      return { name: args.ToolName, input: args.Arguments };
    }
    return;
  },
};
