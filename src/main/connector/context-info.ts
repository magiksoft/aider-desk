import type { ConnectorMessage, ContextFile } from '@common/types';
import type { RequestContextInfoMessage } from '@/messages';

// Leave room for escaped tool results and Socket.IO framing below aiohttp's 4 MiB limit.
const SOURCE_HISTORY_BYTES = 512 * 1024;
export const CONTEXT_INFO_WIRE_BYTES = 1024 * 1024;

const jsonBytesWithin = (value: unknown, limit: number, depth = 0): number => {
  if (limit < 0 || depth > 64) {
    return Infinity;
  }
  if (typeof value === 'string') {
    // Reject oversized strings without allocating their JSON representation.
    return value.length + 2 > limit ? Infinity : Buffer.byteLength(JSON.stringify(value));
  }
  if (Array.isArray(value)) {
    let bytes = 2;
    for (let index = 0; index < value.length && bytes <= limit; index++) {
      bytes += jsonBytesWithin(value[index], limit - bytes, depth + 1) + (index === 0 ? 0 : 1);
    }
    return bytes;
  }
  if (value !== null && typeof value === 'object') {
    let bytes = 2;
    const record = value as Record<string, unknown>;
    for (const key in record) {
      if (!Object.hasOwn(record, key)) {
        continue;
      }
      bytes += jsonBytesWithin(key, limit - bytes, depth + 1) + 2;
      bytes += jsonBytesWithin(record[key], limit - bytes, depth + 1);
      if (bytes > limit) {
        break;
      }
    }
    return bytes;
  }
  if (value == null) {
    return 4;
  }
  if (typeof value === 'boolean' || typeof value === 'number') {
    return Buffer.byteLength(JSON.stringify(value));
  }
  return Infinity;
};

export const selectContextInfoHistory = <T extends { content: unknown }>(history: T[]): { history: T[]; truncated: boolean } => {
  let first = history.length;
  let remaining = SOURCE_HISTORY_BYTES;
  // Keep a contiguous recent tail so a retained tool response cannot be paired with an older, unrelated call.
  while (first > 0) {
    const bytes = jsonBytesWithin(history[first - 1].content, remaining) + 64;
    if (bytes > remaining) {
      break;
    }
    remaining -= bytes;
    first--;
  }
  return {
    history: first === 0 ? history : history.slice(first),
    truncated: first !== 0,
  };
};

export const createContextInfoRequest = (messages: ConnectorMessage[], files: ContextFile[], truncated: boolean): RequestContextInfoMessage | undefined => {
  const request: RequestContextInfoMessage = {
    action: 'request-context-info',
    messages,
    files,
  };
  if (truncated) {
    request.chatHistoryTruncated = true;
  }

  const fits = () => jsonBytesWithin(['message', request], CONTEXT_INFO_WIRE_BYTES - 2) <= CONTEXT_INFO_WIRE_BYTES - 2;
  if (fits()) {
    return request;
  }

  // Files, the repository map, and autocomplete can still be refreshed without the projected history.
  request.messages = [];
  request.chatHistoryTruncated = true;
  return fits() ? request : undefined;
};
