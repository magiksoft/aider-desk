import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProviderProfile, SettingsData } from '@common/types';

const mockGetEffectiveEnvironmentVariable = vi.fn();

vi.mock('@/utils', () => ({
  getEffectiveEnvironmentVariable: (...args: unknown[]) => mockGetEffectiveEnvironmentVariable(...args),
}));

vi.mock('@/logger');

import { atlaraProviderStrategy } from '../atlara';

const profile = {
  id: 'atlara-test',
  provider: { name: 'atlara', apiKey: 'test-key' },
} as unknown as ProviderProfile;

const settings = { aider: { environmentVariables: '', options: '' } } as unknown as SettingsData;

describe('atlara provider', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    mockGetEffectiveEnvironmentVariable.mockReset();
  });

  it('loads model ids from /v1/models', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [
          { id: 'DeepSeek-V4.1-Flash', object: 'model', owned_by: 'atlara' },
          { id: 'GLM-5.3', object: 'model', owned_by: 'atlara' },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await atlaraProviderStrategy.loadModels!(profile, settings);

    expect(fetchMock).toHaveBeenCalledWith('https://api.atlara.ai/v1/models', { headers: { Authorization: 'Bearer test-key' } });
    expect(result.success).toBe(true);
    expect(result.models).toEqual([
      { id: 'DeepSeek-V4.1-Flash', providerId: 'atlara-test' },
      { id: 'GLM-5.3', providerId: 'atlara-test' },
    ]);
  });

  it('returns an error when the models request fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401, statusText: 'Unauthorized', text: async () => 'invalid key' }));

    const result = await atlaraProviderStrategy.loadModels!(profile, settings);

    expect(result.success).toBe(false);
    expect(result.models).toEqual([]);
    expect(result.error).toContain('401');
  });

  it('detects ATLARA_API_KEY from the environment', () => {
    mockGetEffectiveEnvironmentVariable.mockReturnValue({ value: 'k', source: 'env' });
    expect(atlaraProviderStrategy.hasEnvVars(settings)).toBe(true);
    mockGetEffectiveEnvironmentVariable.mockReturnValue(undefined);
    expect(atlaraProviderStrategy.hasEnvVars(settings)).toBe(false);
  });

  it('maps Aider models through the OpenAI-compatible prefix and Atlara base URL', () => {
    const mapping = atlaraProviderStrategy.getAiderMapping(profile, 'DeepSeek-V4.1-Flash', settings, '/project');
    expect(mapping).toEqual({
      modelName: 'openai/DeepSeek-V4.1-Flash',
      environmentVariables: { OPENAI_API_KEY: 'test-key', OPENAI_API_BASE: 'https://api.atlara.ai/v1' },
    });
  });
});
