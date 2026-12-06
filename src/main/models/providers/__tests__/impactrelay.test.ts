import { afterEach, describe, expect, it, vi } from 'vitest';
import { ModelModality, ProviderProfile, SettingsData } from '@common/types';

const mockGetEffectiveEnvironmentVariable = vi.fn();

vi.mock('@/utils', () => ({
  getEffectiveEnvironmentVariable: (...args: unknown[]) => mockGetEffectiveEnvironmentVariable(...args),
}));

vi.mock('@/logger');

import { impactRelayProviderStrategy } from '../impactrelay';

const profile = {
  id: 'impactrelay-test',
  provider: { name: 'impactrelay', apiKey: 'test-key' },
} as unknown as ProviderProfile;

const settings = { aider: { environmentVariables: '', options: '' } } as unknown as SettingsData;

describe('impactrelay provider', () => {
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
            id: 'claude-sonnet-5-5',
            context_length: 1000000,
            max_output_tokens: 128000,
            pricing: { input: 0.2, output: 1, cached_input: 0.02, cache_write: 0.25, unit: 'usd_per_1m_tokens' },
            architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] },
            pricing_per_token: {
              prompt: '0.0000002',
              completion: '0.000001',
              input_cache_read: '0.00000002',
              input_cache_write: '0.00000025',
              currency: 'USD',
            },
          },
          {
            id: 'qwen3.8-27b-free',
            context_length: 131072,
            max_output_tokens: 16384,
            pricing_per_token: { prompt: '0', completion: '0', input_cache_read: '0', input_cache_write: '0', currency: 'USD' },
          },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await impactRelayProviderStrategy.loadModels!(profile, settings);

    expect(fetchMock).toHaveBeenCalledWith('https://api.impact-relay.com/v1/models', { headers: { Authorization: 'Bearer test-key' } });
    expect(result.success).toBe(true);
    expect(result.models[0]).toEqual({
      id: 'claude-sonnet-5-5',
      providerId: 'impactrelay-test',
      maxInputTokens: 1000000,
      maxOutputTokensLimit: 128000,
      inputCostPerToken: 0.0000002,
      outputCostPerToken: 0.000001,
      cacheWriteInputTokenCost: 0.00000025,
      cacheReadInputTokenCost: 0.00000002,
      modalities: { input: [ModelModality.Text, ModelModality.Image], output: [ModelModality.Text] },
    });
    expect(result.models[1].maxInputTokens).toBe(131072);
    expect(result.models[1].inputCostPerToken).toBeUndefined();
    expect(result.models[1].modalities).toBeUndefined();
  });

  it('detects IMPACT_RELAY_API_KEY from the environment', () => {
    mockGetEffectiveEnvironmentVariable.mockReturnValue({ value: 'k', source: 'env' });
    expect(impactRelayProviderStrategy.hasEnvVars(settings)).toBe(true);
    mockGetEffectiveEnvironmentVariable.mockReturnValue(undefined);
    expect(impactRelayProviderStrategy.hasEnvVars(settings)).toBe(false);
  });

  it('maps models to the openai/ prefix for Aider', () => {
    const mapping = impactRelayProviderStrategy.getAiderMapping(profile, 'claude-sonnet-5-5', settings, '/project');

    expect(mapping).toEqual({
      modelName: 'openai/claude-sonnet-5-5',
      environmentVariables: { OPENAI_API_KEY: 'test-key', OPENAI_API_BASE: 'https://api.impact-relay.com/v1' },
    });
  });
});
