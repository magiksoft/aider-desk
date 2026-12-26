import { describe, expect, it } from 'vitest';
import { MessageRole } from '@common/types';

import { CONTEXT_INFO_WIRE_BYTES, createContextInfoRequest, selectContextInfoHistory } from '../context-info';

import type { ConnectorMessage } from '@common/types';

const packetBytes = (request: ReturnType<typeof createContextInfoRequest>) => Buffer.byteLength(`42${JSON.stringify(['message', request])}`);

describe('connector context-info budget', () => {
  it('keeps ordinary history and the original request shape', () => {
    const history: ConnectorMessage[] = [{ role: MessageRole.User, content: 'hello 🎬' }];
    const selection = selectContextInfoHistory(history);
    expect(selection).toEqual({ history, truncated: false });
    expect(createContextInfoRequest(history, [], false)).toEqual({
      action: 'request-context-info',
      messages: history,
      files: [],
    });
  });

  it('rejects a large nested result before converting its history and keeps newer messages', () => {
    const content = { output: { value: 'x'.repeat(5 * 1024 * 1024) } };
    const newest = { content: 'recent' };
    const history = [{ content: 'older' }, { content }, newest];
    expect(selectContextInfoHistory(history)).toEqual({
      history: [newest],
      truncated: true,
    });
    expect(history[1].content).toBe(content);
  });

  it('bounds aggregate history even when each entry fits individually', () => {
    const history = Array.from({ length: 10 }, () => ({
      content: 'a'.repeat(64 * 1024),
    }));
    const result = selectContextInfoHistory(history);
    expect(result.truncated).toBe(true);
    expect(result.history).toEqual(history.slice(-7));
  });

  it('checks the complete frame including escaped content and keeps context files on fallback', () => {
    const files = [{ path: 'example.md', readOnly: true }];
    const messages: ConnectorMessage[] = [{ role: MessageRole.Assistant, content: '\u0001'.repeat(256 * 1024) }];
    const request = createContextInfoRequest(messages, files, false);
    expect(request).toEqual({
      action: 'request-context-info',
      messages: [],
      files,
      chatHistoryTruncated: true,
    });
    expect(packetBytes(request)).toBeLessThanOrEqual(CONTEXT_INFO_WIRE_BYTES);
  });

  it('never sends a frame when the file metadata alone exceeds the budget', () => {
    const files = [{ path: '🎬'.repeat(CONTEXT_INFO_WIRE_BYTES / 2), readOnly: true }];
    expect(createContextInfoRequest([], files, true)).toBeUndefined();
  });
});
