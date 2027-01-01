import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProviderProfile, SettingsData } from '@common/types';

const mockGetEffectiveEnvironmentVariable = vi.fn();

vi.mock('@/utils', () => ({
  getEffectiveEnvironmentVariable: (...args: unknown[]) => mockGetEffectiveEnvironmentVariable(...args),
}));

vi.mock('@/logger');

import { sidehopProviderStrategy } from '../sidehop';

const profile = {
  id: 'sidehop-test',
  provider: { name: 'sidehop', apiKey: 'test-key' },
} as unknown as ProviderProfile;

const settings = { aider: { environmentVariables: '', options: '' } } as unknown as SettingsData;

describe('sidehop provider', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    mockGetEffectiveEnvironmentVariable.mockReset();
  });

  it('maps /v1/models metadata into Model fields and skips non-chat models', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          data: [
            {
              id: 'deepseek-v4.1-flash-1214-uncensored',
              context_length: 1000000,
              pricing: { input: 0.12, output: 0.51, unit: 'USD per 1M tokens' },
              endpoint: '/v1/chat/completions',
            },
            { id: 'bare-model', pricing: { input: 0, output: 0 } },
            { id: 'jev-1.14', context_length: 65536, endpoint: '/v1/decisions' },
          ],
        }),
      }),
    );

    const result = await sidehopProviderStrategy.loadModels!(profile, settings);

    expect(result.success).toBe(true);
    expect(result.models.map((model) => model.id)).toEqual(['deepseek-v4.1-flash-1214-uncensored', 'bare-model']);
    expect(result.models[0].providerId).toBe('sidehop-test');
    expect(result.models[0].maxInputTokens).toBe(1000000);
    expect(result.models[0].inputCostPerToken).toBeCloseTo(0.00000012, 12);
    expect(result.models[0].outputCostPerToken).toBeCloseTo(0.00000051, 12);
    expect(result.models[1].inputCostPerToken).toBeUndefined();
    expect(result.models[1].outputCostPerToken).toBeUndefined();
  });

  it('points Aider at the Sidehop API', () => {
    expect(sidehopProviderStrategy.getAiderMapping(profile, 'glm-5.3', settings, '/project')).toEqual({
      modelName: 'openai/glm-5.3',
      environmentVariables: { OPENAI_API_KEY: 'test-key', OPENAI_API_BASE: 'https://api.sidehop.com/v1' },
    });
  });

  it('detects SIDEHOP_API_KEY from the environment', () => {
    mockGetEffectiveEnvironmentVariable.mockReturnValue({ value: 'k', source: 'env' });
    expect(sidehopProviderStrategy.hasEnvVars(settings)).toBe(true);
    mockGetEffectiveEnvironmentVariable.mockReturnValue(undefined);
    expect(sidehopProviderStrategy.hasEnvVars(settings)).toBe(false);
  });
});
