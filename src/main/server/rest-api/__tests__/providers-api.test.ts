import express from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { ProvidersApi } from '../providers-api';

import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import type { EventsHandler } from '@/events-handler';

describe('ProvidersApi GET /models ETag caching', () => {
  let server: Server;
  let base: string;
  const getProviderModels = vi.fn();

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    const router = express.Router();
    new ProvidersApi({ getProviderModels } as unknown as EventsHandler).registerRoutes(router);
    app.use('/api', router);
    server = await new Promise<Server>((resolve) => {
      const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  });

  beforeEach(() => {
    vi.clearAllMocks();
    getProviderModels.mockResolvedValue({
      models: [{ id: 'gpt-4o', providerId: 'openai', maxInputTokens: 128000 }],
      loading: false,
      errors: {},
    });
  });

  it('returns an ETag header and responds with 304 when If-None-Match matches', async () => {
    const first = await fetch(`${base}/api/models`);
    expect(first.status).toBe(200);
    const etag = first.headers.get('etag');
    expect(etag).toMatch(/^W\/"/);
    expect(first.headers.get('cache-control')).toBe('private, no-cache');
    expect(await first.json()).toEqual({
      models: [{ id: 'gpt-4o', providerId: 'openai', maxInputTokens: 128000 }],
      loading: false,
      errors: {},
    });

    const cached = await fetch(`${base}/api/models`, {
      headers: { 'If-None-Match': etag! },
    });
    expect(cached.status).toBe(304);
    expect(await cached.text()).toBe('');

    // Explicit reload=true bypasses 304
    const reloaded = await fetch(`${base}/api/models?reload=true`, {
      headers: { 'If-None-Match': etag! },
    });
    expect(reloaded.status).toBe(200);
    expect(getProviderModels).toHaveBeenLastCalledWith(true);

    // Changed model list yields a new ETag and 200
    getProviderModels.mockResolvedValue({
      models: [{ id: 'claude-4', providerId: 'anthropic', maxInputTokens: 200000 }],
      loading: false,
      errors: {},
    });
    const updated = await fetch(`${base}/api/models`, {
      headers: { 'If-None-Match': etag! },
    });
    expect(updated.status).toBe(200);
    expect(updated.headers.get('etag')).not.toBe(etag);
  });
});
