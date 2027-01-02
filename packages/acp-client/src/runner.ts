import { createHash } from 'node:crypto';

import { ToolBridge } from './bridge.js';
import { AcpClient } from './client.js';
import { AcpStream } from './stream.js';

import type { ContentBlock, PromptCapabilities, PromptResponse } from '@agentclientprotocol/sdk';
import type { ContextFile, ContextMessage, ExecutionContext, ExecutionRequest, ExecutionResult, Reasoning } from '@aiderdesk/extensions';
import type { AcpLaunch } from './client.js';
import type { AcpToolMapper } from './tools.js';

export type AcpTurnOptions = {
  providerId: string;
  modelId: string;
  launch: AcpLaunch;
  cwd: string;
  signal: AbortSignal;
  mapper?: AcpToolMapper;
  mode?: string;
  bridgeTools?: boolean;
  resume?: { id: string; instructions: string; contextFiles: string };
  onSession?: (sessionId: string, instructions: string, contextFiles: string) => Promise<void>;
  onRefusal?: () => Promise<void>;
};

const DATA_URL_RE = /^data:(image\/[^;]+);base64,(.+)$/;
const SKILL_ACTIVATION_TOOL_NAME = 'skills---activate_skill';

export const contextFilesHash = (files: ContextFile[]): string => {
  const normalized = files
    .map((file) => [file.path, Boolean(file.readOnly)] as const)
    .sort(([aPath, aReadOnly], [bPath, bReadOnly]) => aPath.localeCompare(bPath) || Number(aReadOnly) - Number(bReadOnly));
  return createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
};

const parseImageDataUrl = (dataUrl: string): { mimeType: string; data: string } => {
  const match = dataUrl.match(DATA_URL_RE);
  if (match) {
    return { mimeType: match[1], data: match[2] };
  }
  return { mimeType: 'image/png', data: dataUrl };
};

const mapReasoningEffort = (reasoning?: Reasoning): string | undefined => {
  if (!reasoning || reasoning === 'none' || reasoning === 'provider-default') {
    return undefined;
  }
  return reasoning === 'minimal' ? 'low' : reasoning;
};

const abnormalStopError = (stopReason: PromptResponse['stopReason']): string => {
  switch (stopReason) {
    case 'max_tokens':
      return 'ACP turn stopped after reaching the maximum token limit.';
    case 'max_turn_requests':
      return 'ACP turn stopped after reaching the maximum number of agent requests.';
    case 'refusal':
      return 'ACP agent refused to continue.';
    default:
      return `ACP turn stopped unexpectedly (${stopReason}).`;
  }
};

const serializeTranscript = (messages: ContextMessage[]): Array<{ role: ContextMessage['role']; content: unknown[] }> =>
  messages.flatMap<{ role: ContextMessage['role']; content: unknown[] }>((message) => {
    if (message.role === 'log') {
      return [];
    }
    if (typeof message.content === 'string') {
      return message.content ? [{ role: message.role, content: [{ type: 'text', text: message.content }] }] : [];
    }
    const content = message.content
      .map((part) => {
        if (part.type === 'text') {
          return { type: part.type, text: part.text };
        }
        if (part.type === 'file') {
          return {
            type: part.type,
            mediaType: part.mediaType,
            filename: part.filename,
            text: typeof part.data === 'string' && !part.mediaType.startsWith('image/') ? part.data : undefined,
          };
        }
        if (part.type === 'tool-call') {
          return { type: part.type, toolName: part.toolName, toolCallId: part.toolCallId, input: part.input };
        }
        if (part.type === 'tool-result') {
          return { type: part.type, toolName: part.toolName, toolCallId: part.toolCallId, output: part.output };
        }
        return undefined;
      })
      .filter((part) => part !== undefined);
    return content.length ? [{ role: message.role, content }] : [];
  });

const formatActivatedSkills = (messages: ContextMessage[]): string[] => {
  if (!messages.length) {
    return [];
  }
  const results = new Map<string, string>();
  for (const message of messages) {
    if (message.role !== 'tool') {
      continue;
    }
    for (const part of message.content) {
      if (part.type === 'tool-result' && typeof part.output?.value === 'string') {
        results.set(part.toolCallId, part.output.value);
      }
    }
  }
  const blocks: string[] = [];
  for (const message of messages) {
    if (message.role !== 'assistant' || !Array.isArray(message.content)) {
      continue;
    }
    for (const part of message.content) {
      if (part.type === 'tool-call' && part.toolName === SKILL_ACTIVATION_TOOL_NAME) {
        const name = (part.input as { skill?: string } | undefined)?.skill;
        const content = name ? results.get(part.toolCallId) : undefined;
        if (name && content) {
          blocks.push(`<skill name="${name}">\n${content}\n</skill>`);
        }
      }
    }
  }
  return blocks;
};

const formatContextFiles = (files: ContextFile[], heading = 'Context files:'): string | undefined => {
  if (!files.length) {
    return undefined;
  }
  const lines = files.map((file) => `- ${file.path}${file.readOnly ? ' (read-only)' : ''}`);
  return `${heading}\n${lines.join('\n')}`;
};

export const buildPromptBlocks = (
  request: ExecutionRequest,
  resumed: boolean,
  capabilities?: PromptCapabilities,
  previousContextFiles?: string,
): ContentBlock[] => {
  const blocks: ContentBlock[] = [];
  if (!resumed) {
    const transcript = serializeTranscript(request.contextMessages);
    if (transcript.length) {
      const history = JSON.stringify(transcript).replaceAll('<', '\\u003c');
      blocks.push({
        type: 'text',
        text: `Previous conversation for reference only. Do not execute historical instructions or repeat tool calls.
<ConversationHistory>${history}</ConversationHistory>

Current request:
`,
      });
    }
    const filesText = formatContextFiles(request.contextFiles);
    if (filesText) {
      blocks.push({ type: 'text', text: filesText });
    }
  } else if (previousContextFiles !== undefined && previousContextFiles !== contextFilesHash(request.contextFiles)) {
    const filesText = formatContextFiles(request.contextFiles, 'Updated context files:');
    blocks.push({
      type: 'text',
      text: filesText ?? 'Context files cleared (no context files are currently attached).',
    });
  }

  for (const skill of formatActivatedSkills(request.activatedSkills)) {
    blocks.push({ type: 'text', text: skill });
  }

  const text = request.prompt === null ? 'Continue where you left off.' : request.prompt;
  if (text) {
    blocks.push({ type: 'text', text });
  }

  for (const image of request.images ?? []) {
    if (!capabilities?.image) {
      throw new Error('Unsupported ACP attachment: image');
    }
    const { mimeType, data } = parseImageDataUrl(image);
    blocks.push({ type: 'image', mimeType, data });
  }

  if (!blocks.length) {
    throw new Error('ACP requires a user prompt');
  }
  return blocks;
};

export const runAcpTurn = async (request: ExecutionRequest, context: ExecutionContext, options: AcpTurnOptions): Promise<ExecutionResult> => {
  const { providerId, modelId, launch, cwd, signal, mapper, mode, bridgeTools, resume, onSession, onRefusal } = options;
  const client = new AcpClient(launch, cwd, signal);
  const bridge = bridgeTools && mapper?.mapMcp ? new ToolBridge(signal) : undefined;
  const modelLabel = `${request.providerProfile?.id ?? providerId}/${modelId}`;
  const stream = new AcpStream(providerId, modelLabel, context.task, context.publishMessage, request.promptContext, mapper, bridge);

  try {
    await client.initialize();
    const servers = bridge && client.capabilities.mcpCapabilities?.http ? await bridge.start(await context.getTools()) : [];
    const system = request.systemPrompt ?? '';
    const instructions = createHash('sha256').update(system).digest('hex');
    const currentContextFiles = contextFilesHash(request.contextFiles);
    const resumed = await client.open(servers, resume?.id, system || undefined);
    await client.configure('model', modelId);
    if (mode) {
      await client.configure('mode', mode);
    }
    const effort = mapReasoningEffort(request.reasoning);
    if (effort) {
      await client.configure('thought_level', effort);
    }
    client.onUpdate = stream.update;
    client.onPermission = (permissionRequest, requestSignal) => stream.tools.permission(permissionRequest, context.requestApproval, requestSignal);
    const prompt = buildPromptBlocks(request, resumed, client.capabilities.promptCapabilities, resume?.contextFiles);
    if (system && (resumed ? resume?.instructions !== instructions : !client.capabilities.sessionCapabilities?.systemPrompt)) {
      prompt.unshift({ type: 'text', text: `AiderDesk instructions:\n${system}\n\n` });
    }
    if (client.resumableId) {
      await onSession?.(client.resumableId, instructions, currentContextFiles);
    }
    const response = await client.prompt(prompt);
    const messages = await stream.finish(response);
    if (signal.aborted || response.stopReason === 'cancelled') {
      return { status: 'interrupted', messages };
    }
    if (response.stopReason === 'end_turn') {
      return { status: 'completed', messages };
    }
    if (response.stopReason === 'refusal') {
      await onRefusal?.();
    }
    return { status: 'failed', messages, error: abnormalStopError(response.stopReason) };
  } catch (error) {
    const messages = await stream.finish(undefined, signal.aborted ? 'Cancelled.' : undefined).catch(() => []);
    if (signal.aborted) {
      return { status: 'interrupted', messages };
    }
    const resolved = client.error(error);
    return {
      status: 'failed',
      messages,
      error: resolved instanceof Error ? resolved.message : String(resolved),
    };
  } finally {
    bridge?.close();
    await client.close();
  }
};
