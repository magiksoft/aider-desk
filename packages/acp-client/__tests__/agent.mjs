import { createInterface } from 'node:readline';

const send = (payload) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...payload })}\n`);
const sessionId = 'agent-1';
const update = (patch, id = sessionId) => send({ method: 'session/update', params: { sessionId: id, update: patch } });
const call = {
  toolCallId: 'native-1',
  kind: 'execute',
  name: 'run_command',
  title: 'echo sample',
  rawInput: { CommandLine: 'echo sample' },
};
let promptId;
let resumed = false;
let currentModel = 'first';
let currentThought = 'medium';
let mcpUrl;
const scenario = process.argv[2];
const config = () => [
  {
    id: 'model',
    category: 'model',
    name: 'Model',
    type: 'select',
    currentValue: currentModel,
    options: ['first', 'second'].map((value) => ({ value, name: value })),
  },
  {
    id: 'thought_level',
    category: 'thought_level',
    name: 'Thought Level',
    type: 'select',
    currentValue: currentThought,
    options: ['low', 'medium', 'high', 'xhigh'].map((value) => ({ value, name: value })),
  },
];
for await (const line of createInterface({ input: process.stdin })) {
  const { method, id, params, result } = JSON.parse(line);
  if (method === 'initialize')
    send({
      id,
      result: {
        protocolVersion: 1,
        agentCapabilities: {
          loadSession: true,
          mcpCapabilities: { http: true },
          sessionCapabilities: {
            close: {},
            resume: scenario === 'load-only' ? undefined : {},
          },
        },
      },
    });
  else if (method === 'session/resume' && scenario === 'auth') {
    send({ id, error: { code: -32000, message: 'Authentication required' } });
  } else if (method === 'session/resume' && ['expired', 'retry-load'].includes(scenario)) {
    send({
      id,
      error: {
        code: -32603,
        message: 'Failed to read session; retry, or load it with session/load',
      },
    });
  } else if (method === 'session/load' && scenario === 'expired') {
    send({ id, error: { code: -32002, message: 'Session not found' } });
  } else if (['session/load', 'session/new', 'session/resume'].includes(method)) {
    resumed = params.sessionId === sessionId;
    mcpUrl = params.mcpServers?.find((server) => server.type === 'http')?.url;
    if (method === 'session/load')
      update({
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: 'historical replay' },
      });
    send({ id, result: { sessionId, configOptions: config() } });
  } else if (method === 'session/set_config_option') {
    if (params.configId === 'model') {
      currentModel = params.value;
    } else if (params.configId === 'thought_level') {
      currentThought = params.value;
    }
    send({ id, result: { configOptions: config() } });
  } else if (method === 'session/prompt') {
    promptId = id;
    const lastText = params.prompt.at(-1).text;
    update(
      {
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: 'wrong session' },
      },
      'other',
    );
    if (lastText === 'text-only') {
      update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'hello ' } });
      update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'world' } });
      send({
        id,
        result: {
          stopReason: 'end_turn',
          usage: { inputTokens: 5, outputTokens: 2, totalTokens: 7 },
        },
      });
      continue;
    }
    update({
      sessionUpdate: 'agent_thought_chunk',
      content: { type: 'text', text: resumed ? 'resumed' : 'new' },
    });
    if (lastText.startsWith('stop:')) {
      const stopReason = lastText.slice('stop:'.length);
      update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `partial:${stopReason}` } });
      send({
        id,
        result: {
          stopReason,
          usage: { inputTokens: 4, outputTokens: 2, totalTokens: 6 },
        },
      });
      continue;
    }
    if (lastText === 'inspect') {
      update({
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: JSON.stringify(params.prompt) },
      });
      send({ id, result: { stopReason: 'end_turn' } });
      continue;
    }
    if (lastText === 'inspect-config') {
      update({
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: JSON.stringify({ model: currentModel, thoughtLevel: currentThought }) },
      });
      send({ id, result: { stopReason: 'end_turn' } });
      continue;
    }
    if (lastText === 'bridge') {
      const mcpCall = {
        toolCallId: 'mcp-1',
        name: 'call_mcp_tool',
        title: 'sample',
        rawInput: { ServerName: 'aiderdesk', ToolName: 'tool_0', Arguments: { word: 'apple' } },
      };
      update({ sessionUpdate: 'tool_call', ...mcpCall, status: 'pending' });
      send({
        id: 901,
        method: 'session/request_permission',
        params: {
          sessionId,
          toolCall: mcpCall,
          options: [
            { optionId: 'yes', name: 'Yes', kind: 'allow_once' },
            { optionId: 'no', name: 'No', kind: 'reject_once' },
          ],
        },
      });
      continue;
    }
    if (lastText === 'fail') {
      send({ id, error: { code: -32603, message: 'Prompt failed' } });
      continue;
    }
    if (lastText === 'wait') continue;
    update({ sessionUpdate: 'tool_call', ...call, status: 'pending' });
    send({
      id: 900,
      method: 'session/request_permission',
      params: {
        sessionId,
        toolCall: call,
        options: [
          { optionId: 'yes', name: 'Yes', kind: 'allow_once' },
          { optionId: 'no', name: 'No', kind: 'reject_once' },
        ],
      },
    });
  } else if (id === 900) {
    const ok = result.outcome.optionId === 'yes';
    update({
      sessionUpdate: 'tool_call_update',
      toolCallId: call.toolCallId,
      status: ok ? 'completed' : 'failed',
      rawOutput: ok ? { output: 'sample', exit_code: 0 } : 'Denied',
    });
    update({
      sessionUpdate: 'agent_message_chunk',
      content: { type: 'text', text: ok ? 'done' : 'denied' },
    });
    send({
      id: promptId,
      result: {
        stopReason: 'end_turn',
        usage: { inputTokens: 9, outputTokens: 3, totalTokens: 12 },
      },
    });
  } else if (id === 901) {
    const ok = result.outcome.optionId === 'yes';
    let mcpOutput = 'denied';
    if (ok && mcpUrl) {
      const response = await fetch(mcpUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        body: JSON.stringify({ id: 1, jsonrpc: '2.0', method: 'tools/call', params: { name: 'tool_0', arguments: { word: 'apple' } } }),
      });
      const json = await response.json();
      mcpOutput = json.result?.content?.[0]?.text ?? '';
    }
    update({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'mcp-1',
      status: ok ? 'completed' : 'failed',
      rawOutput: mcpOutput,
    });
    update({
      sessionUpdate: 'agent_message_chunk',
      content: { type: 'text', text: `bridged:${mcpOutput}` },
    });
    send({ id: promptId, result: { stopReason: 'end_turn' } });
  } else if (method === 'session/cancel') send({ id: promptId, result: { stopReason: 'cancelled' } });
  else if (method === 'session/close') send({ id, result: {} });
}
