import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { isDeepStrictEqual } from 'node:util';

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, CallToolResultSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { asSchema } from 'ai';

import { isRecord } from './tools.js';

import type { ToolsetToolEntry } from '@aiderdesk/extensions';
import type { Tool, CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { McpServer } from '@agentclientprotocol/sdk';
import type { MappedTool } from './tools.js';

type Invocation = { tool: MappedTool; started: boolean; result?: unknown; error?: boolean };
type SchemaInput = Parameters<typeof asSchema>[0];

export class ToolBridge {
  private server = createServer();
  private calls = new Map<string, Invocation>();
  private names = new Map<string, string>();
  private tools: Record<string, ToolsetToolEntry> = {};

  constructor(private signal: AbortSignal) {}

  async start(tools: Record<string, ToolsetToolEntry>): Promise<McpServer[]> {
    const definitions: Tool[] = [];
    for (const [original, tool] of Object.entries(tools)) {
      if (!tool.execute || tool.needsApproval) {
        continue;
      }
      const name = `tool_${definitions.length}`;
      this.names.set(name, original);
      this.tools[original] = tool;
      definitions.push({
        name,
        description: `${original}: ${tool.description ?? ''}`,
        inputSchema: (await asSchema(tool.inputSchema as SchemaInput).jsonSchema) as Tool['inputSchema'],
      });
    }
    if (!definitions.length) {
      return [];
    }
    const path = `/${randomBytes(32).toString('hex')}`;
    this.server.on('request', async (req, res) => {
      if (req.method !== 'POST' || req.url !== path || this.signal.aborted) {
        res.writeHead(404).end();
        return;
      }
      const server = new Server({ name: 'aiderdesk', version: '1.0.0' }, { capabilities: { tools: {} } });
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: definitions }));
      server.setRequestHandler(CallToolRequestSchema, async ({ params }) => this.run(params.name, params.arguments ?? {}));
      res.once('close', () => void server.close());
      try {
        await server.connect(transport);
        await transport.handleRequest(req, res);
      } catch {
        if (!res.headersSent) {
          res.writeHead(500);
        }
        res.end();
      }
    });
    await new Promise<void>((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(0, '127.0.0.1', resolve);
    });
    const address = this.server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Failed to bind ACP tool bridge');
    }
    return [{ type: 'http', name: 'aiderdesk', url: `http://127.0.0.1:${address.port}${path}`, headers: [] }];
  }

  authorize(id: string, name: string, input: Record<string, unknown>): boolean {
    const toolName = this.names.get(name);
    if (!toolName || this.calls.has(id) || this.signal.aborted) {
      return false;
    }
    this.calls.set(id, { tool: { toolName, input }, started: false });
    return true;
  }

  peek(id: string): MappedTool | undefined {
    return this.calls.get(id)?.tool;
  }

  private async run(name: string, input: Record<string, unknown>): Promise<CallToolResult> {
    const match = [...this.calls].find(([, call]) => !call.started && call.tool.toolName === this.names.get(name) && isDeepStrictEqual(call.tool.input, input));
    if (!match) {
      return { isError: true, content: [{ type: 'text', text: 'Uncorrelated ACP tool request' }] };
    }
    const [toolCallId, call] = match;
    call.started = true;
    try {
      const tool = this.tools[call.tool.toolName];
      const validation = await asSchema(tool.inputSchema as SchemaInput).validate?.(input);
      if (validation && !validation.success) {
        throw validation.error;
      }
      const args = (validation?.value ?? input) as Record<string, unknown>;
      this.signal.throwIfAborted();
      let result = await tool.execute!(args, { toolCallId, messages: [], abortSignal: this.signal, context: {} });
      if (result && typeof result === 'object' && Symbol.asyncIterator in result) {
        for await (const value of result as AsyncIterable<unknown>) {
          this.signal.throwIfAborted();
          result = value;
        }
      }
      call.result = result;
      const rawOutput = await tool.toModelOutput?.({ toolCallId, input: args, output: result });
      const parsed = CallToolResultSchema.safeParse(result);
      if (!rawOutput && parsed.success) {
        call.error = parsed.data.isError;
        return parsed.data;
      }
      const output = isRecord(rawOutput) && typeof rawOutput.type === 'string' ? rawOutput : undefined;
      call.error = output?.type === 'error-json' || output?.type === 'error-text' || output?.type === 'execution-denied';
      const value = output?.type === 'execution-denied' ? output.reason : output && 'value' in output ? output.value : result;
      return { isError: call.error, content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value ?? null) }] };
    } catch (error) {
      call.error = true;
      call.result = String(error);
      return { isError: true, content: [{ type: 'text', text: String(error) }] };
    }
  }

  finish(id: string) {
    const call = this.calls.get(id);
    this.calls.delete(id);
    return call;
  }

  close() {
    this.calls.clear();
    this.server.close();
    this.server.closeAllConnections();
  }
}
