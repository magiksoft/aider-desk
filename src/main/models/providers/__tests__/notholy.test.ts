import { afterEach, describe, expect, it, vi } from 'vitest';
import { ModelModality, ProviderProfile, SettingsData } from '@common/types';

const mockGetEffectiveEnvironmentVariable = vi.fn();

vi.mock('@/utils', () => ({
  getEffectiveEnvironmentVariable: (...args: unknown[]) => mockGetEffectiveEnvironmentVariable(...args),
}));

vi.mock('@/logger');

import { notholyProviderStrategy } from '../notholy';

const profile = {
  id: 'notholy-test',
  provider: { name: 'notholy', apiKey: 'test-key' },
} as unknown as ProviderProfile;

const settings = { aider: { environmentVariables: '', options: '' } } as unknown as SettingsData;

describe('notholy provider', () => {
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
            id: 'notholy-vector-1214',
            status: 'active',
            context_length: 1048576,
            max_output_tokens: 131072,
            input_modalities: ['text', 'image'],
            pricing: { input: '0.140000', output: '0.520000', cached_input: '0.024000', currency: 'USD', unit: '1M tokens' },
          },
          { id: 'bare-model' },
          { id: 'retired-model', status: 'deprecated' },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await notholyProviderStrategy.loadModels!(profile, settings);

    expect(fetchMock).toHaveBeenCalledWith('https://api.notholy.com/v1/models', { headers: { Authorization: 'Bearer test-key' } });
    expect(result.success).toBe(true);
    expect(result.models.map((model) => model.id)).toEqual(['notholy-vector-1214', 'bare-model']);
    expect(result.models[0]).toEqual({
      id: 'notholy-vector-1214',
      providerId: 'notholy-test',
      maxInputTokens: 1048576,
      maxOutputTokensLimit: 131072,
      inputCostPerToken: 0.00000014,
      outputCostPerToken: 0.00000052,
      cacheReadInputTokenCost: 0.000000024,
      modalities: { input: [ModelModality.Text, ModelModality.Image], output: [ModelModality.Text] },
    });
    expect(result.models[1].maxInputTokens).toBeUndefined();
    expect(result.models[1].inputCostPerToken).toBeUndefined();
    expect(result.models[1].modalities).toBeUndefined();
  });

  it('detects NOTHOLY_API_KEY from the environment', () => {
    mockGetEffectiveEnvironmentVariable.mockReturnValue({ value: 'k', source: 'env' });
    expect(notholyProviderStrategy.hasEnvVars(settings)).toBe(true);
    mockGetEffectiveEnvironmentVariable.mockReturnValue(undefined);
    expect(notholyProviderStrategy.hasEnvVars(settings)).toBe(false);
  });

  it('maps Aider models through the OpenAI-compatible prefix and NotHoly base URL', () => {
    const mapping = notholyProviderStrategy.getAiderMapping(profile, 'notholy-vector-1214', settings, '/project');
    expect(mapping).toEqual({
      modelName: 'openai/notholy-vector-1214',
      environmentVariables: { OPENAI_API_KEY: 'test-key', OPENAI_API_BASE: 'https://api.notholy.com/v1' },
    });
  });
});
