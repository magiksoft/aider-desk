import { createInterface } from "node:readline";

const send = (payload) =>
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...payload })}\n`);
const sessionId = "agent-1";
const update = (patch, id = sessionId) =>
  send({ method: "session/update", params: { sessionId: id, update: patch } });
const call = {
  toolCallId: "native-1",
  kind: "execute",
  name: "run_command",
  title: "echo sample",
  rawInput: { CommandLine: "echo sample" },
};
let promptId;
let resumed = false;
const scenario = process.argv[2];
const config = (currentValue) => [
  {
    id: "model",
    category: "model",
    name: "Model",
    type: "select",
    currentValue,
    options: ["first", "second"].map((value) => ({ value, name: value })),
  },
];
for await (const line of createInterface({ input: process.stdin })) {
  const { method, id, params, result } = JSON.parse(line);
  if (method === "initialize")
    send({
      id,
      result: {
        protocolVersion: 1,
        agentCapabilities: {
          loadSession: true,
          sessionCapabilities: {
            close: {},
            resume: scenario === "load-only" ? undefined : {},
          },
        },
      },
    });
  else if (method === "session/resume" && scenario === "auth") {
    send({ id, error: { code: -32000, message: "Authentication required" } });
  } else if (
    method === "session/resume" &&
    ["expired", "retry-load"].includes(scenario)
  ) {
    send({
      id,
      error: {
        code: -32603,
        message: "Failed to read session; retry, or load it with session/load",
      },
    });
  } else if (method === "session/load" && scenario === "expired") {
    send({ id, error: { code: -32002, message: "Session not found" } });
  } else if (
    ["session/load", "session/new", "session/resume"].includes(method)
  ) {
    resumed = params.sessionId === sessionId;
    if (method === "session/load")
      update({
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: "historical replay" },
      });
    send({ id, result: { sessionId, configOptions: config("first") } });
  } else if (method === "session/set_config_option")
    send({ id, result: { configOptions: config(params.value) } });
  else if (method === "session/prompt") {
    promptId = id;
    update(
      {
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: "wrong session" },
      },
      "other",
    );
    update({
      sessionUpdate: "agent_thought_chunk",
      content: { type: "text", text: resumed ? "resumed" : "new" },
    });
    if (params.prompt.at(-1).text === "inspect") {
      update({
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: JSON.stringify(params.prompt) },
      });
      send({ id, result: { stopReason: "end_turn" } });
      continue;
    }
    if (params.prompt.at(-1).text === "fail") {
      send({ id, error: { code: -32603, message: "Prompt failed" } });
      continue;
    }
    if (params.prompt.at(-1).text === "wait") continue;
    update({ sessionUpdate: "tool_call", ...call, status: "pending" });
    send({
      id: 900,
      method: "session/request_permission",
      params: {
        sessionId,
        toolCall: call,
        options: [
          { optionId: "yes", name: "Yes", kind: "allow_once" },
          { optionId: "no", name: "No", kind: "reject_once" },
        ],
      },
    });
  } else if (id === 900) {
    const ok = result.outcome.optionId === "yes";
    update({
      sessionUpdate: "tool_call_update",
      toolCallId: call.toolCallId,
      status: ok ? "completed" : "failed",
      rawOutput: ok ? { output: "sample", exit_code: 0 } : "Denied",
    });
    update({
      sessionUpdate: "agent_message_chunk",
      content: { type: "text", text: ok ? "done" : "denied" },
    });
    send({
      id: promptId,
      result: {
        stopReason: "end_turn",
        usage: { inputTokens: 9, outputTokens: 3, totalTokens: 12 },
      },
    });
  } else if (method === "session/cancel")
    send({ id: promptId, result: { stopReason: "cancelled" } });
  else if (method === "session/close") send({ id, result: {} });
}
