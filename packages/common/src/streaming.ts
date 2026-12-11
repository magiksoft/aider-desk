import type { ToolInputArgsDelta } from './types';

export interface StreamingConfig {
  disableStreaming?: boolean;
  requireStreaming?: boolean;
}

export const applyToolInputArgsDelta = (existing: Record<string, unknown>, delta: ToolInputArgsDelta | undefined): Record<string, unknown> => {
  if (!delta || (!delta.set && !delta.append)) {
    return existing;
  }

  const next: Record<string, unknown> = { ...existing };

  if (delta.set) {
    for (const [key, value] of Object.entries(delta.set)) {
      next[key] = value;
    }
  }

  if (delta.append) {
    for (const [key, suffix] of Object.entries(delta.append)) {
      const current = next[key];
      next[key] = typeof current === 'string' ? current + suffix : suffix;
    }
  }

  return next;
};

export const resolveStreamingConfig = (...sources: (Partial<Record<keyof StreamingConfig, unknown>> | undefined)[]): Required<StreamingConfig> => {
  const result = { disableStreaming: false, requireStreaming: false };
  for (const source of sources) {
    if (!source) {
      continue;
    }
    if (typeof source.disableStreaming === 'boolean') {
      result.disableStreaming = source.disableStreaming;
    }
    if (typeof source.requireStreaming === 'boolean') {
      result.requireStreaming = source.requireStreaming;
    }
    if (source.requireStreaming === true) {
      result.disableStreaming = false;
    } else if (source.disableStreaming === true) {
      result.requireStreaming = false;
    }
  }
  return result;
};
