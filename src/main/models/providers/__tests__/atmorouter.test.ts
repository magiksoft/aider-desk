import { afterEach, describe, expect, it, vi } from 'vitest';
import { ModelModality, ProviderProfile, SettingsData } from '@common/types';

const mockGetEffectiveEnvironmentVariable = vi.fn();

vi.mock('@/utils', () => ({
  getEffectiveEnvironmentVariable: (...args: unknown[]) => mockGetEffectiveEnvironmentVariable(...args),
}));

vi.mock('@/logger');

import { atmoRouterProviderStrategy } from '../atmorouter';

const profile = {
  id: 'atmorouter-test',
  provider: { name: 'atmorouter', apiKey: 'test-key' },
} as unknown as ProviderProfile;

const settings = { aider: { environmentVariables: '', options: '' } } as unknown as SettingsData;

describe('atmorouter provider', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    mockGetEffectiveEnvironmentVariable.mockReset();
  });

  it('maps /v1/models metadata into Model fields', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [
          {
            id: 'zai/glm-5.3',
            context_length: 200000,
            max_output_tokens: 131072,
            modality: 'text,image',
            pricing: { input: 0.6, output: 2.2, cached_input: 0.11 },
          },
          { id: 'bare/model' },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await atmoRouterProviderStrategy.loadModels!(profile, settings);

    expect(fetchMock).toHaveBeenCalledWith('https://atmorouter.dev/v1/models', { headers: { Authorization: 'Bearer test-key' } });
    expect(result.success).toBe(true);
    expect(result.models[0]).toEqual({
      id: 'zai/glm-5.3',
      providerId: 'atmorouter-test',
      maxInputTokens: 200000,
      maxOutputTokensLimit: 131072,
      modalities: { input: [ModelModality.Text, ModelModality.Image], output: [ModelModality.Text] },
    });
    expect(result.models[1].maxInputTokens).toBeUndefined();
    expect(result.models[1].modalities).toBeUndefined();
  });

  it('detects ATMOROUTER_API_KEY from the environment', () => {
    mockGetEffectiveEnvironmentVariable.mockReturnValue({ value: 'k', source: 'env' });
    expect(atmoRouterProviderStrategy.hasEnvVars(settings)).toBe(true);
    mockGetEffectiveEnvironmentVariable.mockReturnValue(undefined);
    expect(atmoRouterProviderStrategy.hasEnvVars(settings)).toBe(false);
  });

  it('maps Aider models through the OpenAI-compatible prefix and AtmoRouter base URL', () => {
    const mapping = atmoRouterProviderStrategy.getAiderMapping(profile, 'ds/deepseek-v4-pro', settings, '/project');
    expect(mapping).toEqual({
      modelName: 'openai/ds/deepseek-v4-pro',
      environmentVariables: { OPENAI_API_KEY: 'test-key', OPENAI_API_BASE: 'https://atmorouter.dev/v1' },
    });
  });
});
