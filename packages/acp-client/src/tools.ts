import type { RequestPermissionRequest, RequestPermissionResponse, ToolCallUpdate } from '@agentclientprotocol/sdk';
import type { JSONValue, ProviderToolApprovalHandler } from '@aiderdesk/extensions';
import type { ToolBridge } from './bridge.js';

export type AcpToolCall = ToolCallUpdate;
export type MappedTool = { toolName: string; input: Record<string, unknown> };
export type AcpToolMapper = {
  mapTool: (call: AcpToolCall) => MappedTool | undefined;
  mapResult?: (call: AcpToolCall, tool: MappedTool) => JSONValue | undefined;
  mapApproval?: (request: AcpToolCall) => MappedTool | MappedTool[] | undefined;
  mapMcp?: (call: AcpToolCall) => { name: string; input: Record<string, unknown> } | undefined;
};
export type ToolEventSink = {
  onStart?: (toolCallId: string, tool: MappedTool) => void;
  onFinish: (toolCallId: string, tool: MappedTool, result: JSONValue, isError: boolean) => void;
};

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

export const powerTools = {
  read: (filePath: string): MappedTool => ({ toolName: 'power---file_read', input: { filePath } }),
  write: (filePath: string, content: string): MappedTool => ({ toolName: 'power---file_write', input: { filePath, content, mode: 'overwrite' } }),
  edit: (filePath: string, searchTerm: string, replacementText: string): MappedTool => ({
    toolName: 'power---file_edit',
    input: { filePath, searchTerm, replacementText },
  }),
  bash: (command: string, cwd?: string): MappedTool => ({ toolName: 'power---bash', input: { command, ...(cwd ? { cwd } : {}) } }),
};

export const genericTool = (provider: string, call: AcpToolCall): MappedTool => {
  const diffs = call.content?.filter((part) => part.type === 'diff') ?? [];
  if (diffs.length === 1) {
    const { path, oldText, newText } = diffs[0];
    return oldText == null ? powerTools.write(path, newText) : powerTools.edit(path, oldText, newText);
  }
  if (call.kind === 'read' && call.locations?.length === 1) {
    return powerTools.read(call.locations[0].path);
  }
  if (call.kind === 'execute' && isRecord(call.rawInput) && typeof call.rawInput.command === 'string') {
    return powerTools.bash(call.rawInput.command, typeof call.rawInput.cwd === 'string' ? call.rawInput.cwd : undefined);
  }
  const name = (call.name || call.kind || 'tool').replace(/[^a-zA-Z0-9_]/g, '_');
  return { toolName: `${provider}---${name}`, input: { title: call.title, rawInput: call.rawInput, locations: call.locations } };
};

const genericResult = (call: AcpToolCall, tool: MappedTool): unknown => {
  const content = call.content ?? [];
  if (call.status === 'completed' && (tool.toolName === 'power---file_edit' || tool.toolName === 'power---file_write')) {
    const action = tool.toolName === 'power---file_edit' ? 'edited' : 'wrote to';
    return `Successfully ${action} '${tool.input.filePath}'`;
  }
  const text = content.flatMap((part) => (part.type === 'content' && part.content.type === 'text' ? [part.content.text] : [])).join('\n');
  const raw = call.rawOutput;
  const empty = raw == null || (typeof raw === 'string' && !raw.trim()) || (Array.isArray(raw) && !raw.length);
  const output = call.status === 'failed' && empty ? text || 'The agent reported a failure but provided no error details.' : (raw ?? (text || content));
  if (tool.toolName.startsWith('power---file_')) {
    const message = typeof output === 'string' ? output : text || JSON.stringify(output);
    return call.status === 'failed' ? `Error: ${message}` : message;
  }
  if (tool.toolName === 'power---bash') {
    if (isRecord(output) && typeof output.stdout === 'string') {
      return output;
    }
    const failed = call.status === 'failed';
    const message = typeof output === 'string' ? output : JSON.stringify(output);
    return { stdout: failed ? '' : message, stderr: failed ? message : '', exitCode: failed ? 1 : 0 };
  }
  return output;
};

export const cancelled: RequestPermissionResponse = { outcome: { outcome: 'cancelled' } };

export class ToolEvents {
  private calls = new Map<string, AcpToolCall>();
  private completed = new Set<string>();
  private requested = new Set<string>();

  constructor(
    private provider: string,
    private sink: ToolEventSink,
    private mapper?: AcpToolMapper,
    private bridge?: ToolBridge,
  ) {}

  private merge(patch: AcpToolCall): AcpToolCall {
    const call = {
      ...this.calls.get(patch.toolCallId),
      ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v != null)),
      toolCallId: patch.toolCallId,
    };
    this.calls.set(call.toolCallId, call);
    return call;
  }

  private async approveNative(call: AcpToolCall, approve: ProviderToolApprovalHandler, signal: AbortSignal): Promise<boolean> {
    const mapped = this.mapper?.mapApproval?.(call);
    if (!mapped) {
      return false;
    }
    const tools = Array.isArray(mapped) ? mapped : [mapped];
    for (const [index, tool] of tools.entries()) {
      if (signal.aborted || this.completed.has(call.toolCallId)) {
        return false;
      }
      const position = tools.length > 1 ? ` (${index + 1}/${tools.length})` : '';
      const input = tools.length > 1 ? tool.input : call.rawInput;
      const [approved] = await approve(
        tool.toolName,
        tool.input,
        `Allow ${this.provider} native ${call.name}${position}?\n${JSON.stringify(input, null, 2)}`,
        `${this.provider} native tool`,
      );
      if (!approved) {
        return false;
      }
    }
    return tools.length > 0;
  }

  async permission(
    request: RequestPermissionRequest,
    approve: ProviderToolApprovalHandler | undefined,
    signal: AbortSignal,
  ): Promise<RequestPermissionResponse> {
    const { toolCall, options } = request;
    const id = toolCall.toolCallId;
    if (signal.aborted || this.completed.has(id) || this.requested.has(id)) {
      return cancelled;
    }
    this.requested.add(id);
    this.merge(toolCall);
    const allow = options.find((option) => option.kind === 'allow_once');
    const deny = options.find((option) => option.kind === 'reject_once');
    let permitted = false;
    if (allow) {
      // Only a self-contained permission request can authorize execution. Display patches are not authority.
      const mcp = this.mapper?.mapMcp?.(toolCall);
      if (mcp && this.bridge) {
        permitted = this.bridge.authorize(id, mcp.name, mcp.input);
      } else if (approve) {
        permitted = await this.approveNative(toolCall, approve, signal);
      }
    }
    const choice = permitted ? allow : deny;
    return choice && !signal.aborted && !this.completed.has(id) ? { outcome: { outcome: 'selected', optionId: choice.optionId } } : cancelled;
  }

  update(patch: AcpToolCall): void {
    const id = patch.toolCallId;
    if (this.completed.has(id)) {
      return;
    }
    const call = this.merge(patch);
    if (call.status !== 'failed' && call.status !== 'completed') {
      const tool = this.bridge?.peek(id) ?? this.mapper?.mapTool(call) ?? genericTool(this.provider, call);
      this.sink.onStart?.(id, tool);
      return;
    }
    this.completed.add(id);
    this.calls.delete(id);
    const bridged = this.bridge?.finish(id);
    const tool = bridged?.tool ?? this.mapper?.mapTool(call) ?? genericTool(this.provider, call);
    const result = bridged?.result ?? this.mapper?.mapResult?.(call, tool) ?? genericResult(call, tool);
    const normalized = JSON.parse(JSON.stringify(result ?? '')) as JSONValue;
    this.sink.onFinish(id, tool, normalized, call.status === 'failed' || Boolean(bridged?.error));
  }

  finish(reason = 'Agent ended the turn before reporting a result.'): void {
    for (const toolCallId of [...this.calls.keys()]) {
      this.update({ toolCallId, status: 'failed', rawOutput: reason });
    }
  }
}
