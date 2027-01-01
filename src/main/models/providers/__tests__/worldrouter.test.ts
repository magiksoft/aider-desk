import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProviderProfile, SettingsData } from '@common/types';

const mockGetEffectiveEnvironmentVariable = vi.fn();

vi.mock('@/utils', () => ({
  getEffectiveEnvironmentVariable: (...args: unknown[]) => mockGetEffectiveEnvironmentVariable(...args),
}));

vi.mock('@/logger');

import { worldRouterProviderStrategy } from '../worldrouter';

const profile = {
  id: 'worldrouter-test',
  provider: { name: 'worldrouter', apiKey: 'test-key' },
} as unknown as ProviderProfile;

const settings = { aider: { environmentVariables: '', options: '' } } as unknown as SettingsData;

describe('worldrouter provider', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    mockGetEffectiveEnvironmentVariable.mockReset();
  });

  it('maps /v1/models ids into Model entries', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [
          { id: 'claude-sonnet-4-6:value-lite', object: 'model', created: 1677610602, owned_by: 'anthropic' },
          { id: 'deepseek-v4-flash', object: 'model', created: 1677610602, owned_by: 'deepseek' },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await worldRouterProviderStrategy.loadModels!(profile, settings);

    expect(fetchMock).toHaveBeenCalledWith('https://inference-api.worldrouter.ai/v1/models', { headers: { Authorization: 'Bearer test-key' } });
    expect(result.success).toBe(true);
    expect(result.models).toEqual([
      { id: 'claude-sonnet-4-6:value-lite', providerId: 'worldrouter-test' },
      { id: 'deepseek-v4-flash', providerId: 'worldrouter-test' },
    ]);
  });

  it('returns no models without an API key', async () => {
    mockGetEffectiveEnvironmentVariable.mockReturnValue(undefined);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const noKey = { ...profile, provider: { name: 'worldrouter', apiKey: '' } } as unknown as ProviderProfile;

    const result = await worldRouterProviderStrategy.loadModels!(noKey, settings);

    expect(result).toEqual({ models: [], success: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('detects WORLDROUTER_API_KEY from the environment', () => {
    mockGetEffectiveEnvironmentVariable.mockReturnValue({ value: 'k', source: 'env' });
    expect(worldRouterProviderStrategy.hasEnvVars(settings)).toBe(true);
    mockGetEffectiveEnvironmentVariable.mockReturnValue(undefined);
    expect(worldRouterProviderStrategy.hasEnvVars(settings)).toBe(false);
  });

  it('maps Aider models through the OpenAI-compatible prefix and WorldRouter base URL', () => {
    const mapping = worldRouterProviderStrategy.getAiderMapping(profile, 'deepseek-v4-flash', settings, '/project');
    expect(mapping).toEqual({
      modelName: 'openai/deepseek-v4-flash',
      environmentVariables: { OPENAI_API_KEY: 'test-key', OPENAI_API_BASE: 'https://inference-api.worldrouter.ai/v1' },
    });
  });
});
