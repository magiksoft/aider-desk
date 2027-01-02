import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { ToolEvents, genericTool } from '../src/tools';
import { ToolBridge } from '../src/bridge';
import { antigravityTools } from '../../extensions/extensions/antigravity-acp/tools';

import type { RequestPermissionRequest } from '@agentclientprotocol/sdk';
import type { ToolsetToolEntry } from '@aiderdesk/extensions';

const options: RequestPermissionRequest['options'] = [
  { optionId: 'always', name: 'Always', kind: 'allow_always' },
  { optionId: 'deny', name: 'No', kind: 'reject_once' },
  { optionId: 'allow', name: 'Yes', kind: 'allow_once' },
];
const signal = new AbortController().signal;
const createSink = () => ({ onStart: vi.fn(), onFinish: vi.fn() });

describe('ACP tools', () => {
  it('merges patches per ID, emits live start updates, retains input and emits one renderer-compatible edit on completion', () => {
    const sink = createSink();
    const events = new ToolEvents('agy', sink, antigravityTools);
    events.update({ toolCallId: 'edit', kind: 'edit', name: 'edit_file', rawInput: { Path: 'a', Target: 'one', Replacement: 'two' } });
    events.update({ toolCallId: 'other', title: 'custom', name: 'my_action', status: 'completed', rawOutput: { ok: true } });
    events.update({ toolCallId: 'edit', content: [{ type: 'diff', path: 'a', oldText: 'one\n', newText: 'two\n' }] });
    events.update({ toolCallId: 'edit', status: 'completed' });
    events.update({ toolCallId: 'edit', status: 'completed' });
    expect(sink.onStart).toHaveBeenCalledTimes(2);
    expect(sink.onStart).toHaveBeenNthCalledWith(1, 'edit', {
      toolName: 'power---file_edit',
      input: { filePath: 'a', searchTerm: 'one', replacementText: 'two' },
    });
    expect(sink.onFinish).toHaveBeenCalledTimes(2);
    expect(sink.onFinish.mock.calls[0][1].toolName).toBe('agy---my_action');
    expect(sink.onFinish.mock.calls[1][1]).toEqual({
      toolName: 'power---file_edit',
      input: { filePath: 'a', searchTerm: 'one', replacementText: 'two' },
    });
    expect(sink.onFinish.mock.calls[1][2]).toBe("Successfully edited 'a'");
    expect(sink.onFinish.mock.calls[1][3]).toBe(false);
  });
  it('maps generic diffs, reads, and both observed Antigravity file inputs', () => {
    expect(genericTool('test', { toolCallId: '1', content: [{ type: 'diff', path: 'a', newText: 'data' }] }).toolName).toBe('power---file_write');
    expect(genericTool('test', { toolCallId: '1', kind: 'read', locations: [{ path: 'a' }] }).input).toEqual({ filePath: 'a' });
    expect(antigravityTools.mapTool({ toolCallId: '2', kind: 'read', name: 'read_file', rawInput: { Path: 'a' } })?.input).toEqual({ filePath: 'a' });
    expect(antigravityTools.mapTool({ toolCallId: '3', kind: 'edit', name: 'write_file', rawInput: { Path: 'b', Content: 'data' } })?.input).toMatchObject({
      filePath: 'b',
      content: 'data',
    });
  });
  it('does not authorize an unknown or incomplete native tool from a display hint or previous patch', async () => {
    const approve = vi.fn(async (): Promise<[boolean]> => [true]);
    const events = new ToolEvents('agy', createSink(), antigravityTools);
    const toolCall = { toolCallId: 'x', kind: 'execute' as const, name: 'run_command', title: 'echo sample' };
    events.update({ ...toolCall, rawInput: { CommandLine: 'echo sample' } });
    expect((await events.permission({ sessionId: 's', options, toolCall }, approve, signal)).outcome).toEqual({ outcome: 'selected', optionId: 'deny' });
    expect(approve).not.toHaveBeenCalled();
  });
  describe('Antigravity edit batches', () => {
    const edits = [
      { Target: 'release: () => void;', Replacement: 'release: (failed: boolean) => void;' },
      { Target: 'this.run.release();', Replacement: 'this.run.release(failed);' },
    ];
    const rawInput = { Path: 'model.ts', Edits: edits };
    const toolCall = { toolCallId: 'batch', kind: 'edit' as const, name: 'edit_file', rawInput };
    const request = { sessionId: 's', options, toolCall };

    it('checks each replacement and reports the native diff once without re-executing the tool', async () => {
      const approve = vi.fn(async (): Promise<[boolean]> => [true]);
      const sink = createSink();
      const events = new ToolEvents('agy', sink, antigravityTools);
      expect((await events.permission(request, approve, signal)).outcome).toEqual({ outcome: 'selected', optionId: 'allow' });
      expect(approve).toHaveBeenCalledTimes(2);
      for (const [index, edit] of edits.entries()) {
        expect(approve).toHaveBeenNthCalledWith(
          index + 1,
          'power---file_edit',
          { filePath: rawInput.Path, searchTerm: edit.Target, replacementText: edit.Replacement },
          expect.stringContaining(`${index + 1}/2`),
          expect.any(String),
        );
      }
      const oldText = edits.map((edit) => edit.Target).join('\n...\n');
      const newText = edits.map((edit) => edit.Replacement).join('\n...\n');
      events.update({ toolCallId: 'batch', status: 'completed', content: [{ type: 'diff', path: rawInput.Path, oldText, newText }] });
      events.update({ toolCallId: 'batch', status: 'completed' });
      expect(sink.onFinish).toHaveBeenCalledTimes(1);
      expect(sink.onFinish).toHaveBeenCalledWith(
        'batch',
        { toolName: 'power---file_edit', input: { filePath: rawInput.Path, searchTerm: oldText, replacementText: newText } },
        "Successfully edited 'model.ts'",
        false,
      );
    });

    it('rejects the entire operation on a veto and preserves all edits when no diff is available', async () => {
      const approve = vi.fn(async (): Promise<[boolean]> => [false]).mockResolvedValueOnce([true]);
      const sink = createSink();
      const events = new ToolEvents('agy', sink, antigravityTools);
      expect((await events.permission(request, approve, signal)).outcome).toEqual({ outcome: 'selected', optionId: 'deny' });
      expect(approve).toHaveBeenCalledTimes(2);
      events.update({ toolCallId: 'batch', status: 'failed', rawOutput: 'Permission denied' });
      expect(sink.onFinish).toHaveBeenCalledWith('batch', expect.objectContaining({ input: expect.objectContaining({ rawInput }) }), 'Permission denied', true);
    });

    it('fails closed without an approval handler or with no mapped checks', async () => {
      const events = new ToolEvents('agy', createSink(), antigravityTools);
      expect((await events.permission(request, undefined, signal)).outcome).toEqual({ outcome: 'selected', optionId: 'deny' });
      const approve = vi.fn(async (): Promise<[boolean]> => [true]);
      const empty = new ToolEvents('agy', createSink(), { ...antigravityTools, mapApproval: () => [] });
      expect((await empty.permission(request, approve, signal)).outcome).toEqual({ outcome: 'selected', optionId: 'deny' });
      expect(approve).not.toHaveBeenCalled();
    });

    it('stops asking after a refusal or cancellation', async () => {
      const refuse = vi.fn(async (): Promise<[boolean]> => [false]);
      const events = new ToolEvents('agy', createSink(), antigravityTools);
      expect((await events.permission(request, refuse, signal)).outcome).toEqual({ outcome: 'selected', optionId: 'deny' });
      expect(refuse).toHaveBeenCalledOnce();
      const controller = new AbortController();
      const abort = vi.fn(async (): Promise<[boolean]> => {
        controller.abort();
        return [true];
      });
      const cancelled = new ToolEvents('agy', createSink(), antigravityTools);
      expect((await cancelled.permission(request, abort, controller.signal)).outcome).toEqual({ outcome: 'cancelled' });
      expect(abort).toHaveBeenCalledOnce();
    });

    it.each([
      { Path: 'model.ts', Edits: [] },
      { Path: 'model.ts', Edits: [edits[0], null] },
      { Path: 'model.ts', Edits: [edits[0], { Target: 'missing replacement' }] },
      { Path: 'model.ts', Edits: [{ ...edits[0], Path: 'other.ts' }] },
      { ...rawInput, ...edits[0] },
      { ...rawInput, Path: ' ' },
    ])('denies malformed input before asking for any approvals: %j', async (input) => {
      const approve = vi.fn(async (): Promise<[boolean]> => [true]);
      const events = new ToolEvents('agy', createSink(), antigravityTools);
      const invalid = { ...request, toolCall: { ...toolCall, rawInput: input } };
      expect((await events.permission(invalid, approve, signal)).outcome).toEqual({ outcome: 'selected', optionId: 'deny' });
      expect(approve).not.toHaveBeenCalled();
    });

    it('keeps single edits and deletions working and explains missing error details', async () => {
      const approve = vi.fn(async (): Promise<[boolean]> => [true]);
      const sink = createSink();
      const events = new ToolEvents('agy', sink, antigravityTools);
      const single = { ...toolCall, rawInput: { Path: rawInput.Path, Target: 'old', Replacement: '' } };
      expect((await events.permission({ ...request, toolCall: single }, approve, signal)).outcome).toEqual({ outcome: 'selected', optionId: 'allow' });
      expect(approve).toHaveBeenCalledOnce();
      events.update({ toolCallId: 'batch', status: 'failed', content: [] });
      expect(sink.onFinish).toHaveBeenCalledWith('batch', expect.anything(), expect.stringContaining('no error details'), true);
    });
  });

  it('only accepts a matching authorized MCP call once', async () => {
    const execute = vi.fn(async () => 'green');
    const bridge = new ToolBridge(signal);
    try {
      const tools: Record<string, ToolsetToolEntry> = {
        sample: { description: 'Sample tool', inputSchema: z.object({ word: z.string() }), execute },
      };
      const [server] = await bridge.start(tools);
      if (!('url' in server)) {
        throw new Error('expected HTTP MCP');
      }
      const invoke = async (word: string) => {
        const response = await fetch(server.url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
          body: JSON.stringify({ id: 1, jsonrpc: '2.0', method: 'tools/call', params: { name: 'tool_0', arguments: { word } } }),
        });
        return (await response.json()).result;
      };
      const events = new ToolEvents('agy', createSink(), antigravityTools, bridge);
      const toolCall = { toolCallId: 'm', name: 'call_mcp_tool', rawInput: { ServerName: 'aiderdesk', ToolName: 'tool_0', Arguments: { word: 'apple' } } };
      expect((await events.permission({ sessionId: 's', options, toolCall }, undefined, signal)).outcome).toEqual({ outcome: 'selected', optionId: 'allow' });
      expect((await invoke('pear')).isError).toBe(true);
      expect((await invoke('apple')).content).toEqual([{ type: 'text', text: 'green' }]);
      expect((await invoke('apple')).isError).toBe(true);
      expect(execute).toHaveBeenCalledOnce();
    } finally {
      bridge.close();
    }
  });
});
