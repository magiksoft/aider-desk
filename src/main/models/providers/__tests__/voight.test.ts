import { afterEach, describe, expect, it, vi } from 'vitest';
import { ModelModality, ProviderProfile, SettingsData } from '@common/types';

const mockGetEffectiveEnvironmentVariable = vi.fn();

vi.mock('@/utils', () => ({
  getEffectiveEnvironmentVariable: (...args: unknown[]) => mockGetEffectiveEnvironmentVariable(...args),
}));

vi.mock('@/logger');

import { voightProviderStrategy } from '../voight';

const profile = {
  id: 'voight-test',
  provider: { name: 'voight', apiKey: 'test-key' },
} as unknown as ProviderProfile;

const settings = { aider: { environmentVariables: '', options: '' } } as unknown as SettingsData;

describe('voight provider', () => {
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
            id: 'qwen/qwen4-35b-a3b',
            context_length: 131072,
            max_output_tokens: 8192,
            architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] },
            pricing: { prompt: '0.000000056', completion: '0.00000021', request: '0' },
          },
          { id: 'bare/model', pricing: { prompt: '0', completion: '0' } },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await voightProviderStrategy.loadModels!(profile, settings);

    expect(fetchMock).toHaveBeenCalledWith('https://gateway.voight.xyz/v1/models', { headers: { Authorization: 'Bearer test-key' } });
    expect(result.success).toBe(true);
    expect(result.models[0]).toEqual({
      id: 'qwen/qwen4-35b-a3b',
      providerId: 'voight-test',
      maxInputTokens: 131072,
      maxOutputTokensLimit: 8192,
      inputCostPerToken: 0.000000056,
      outputCostPerToken: 0.00000021,
      cacheWriteInputTokenCost: undefined,
      cacheReadInputTokenCost: undefined,
      modalities: { input: [ModelModality.Text, ModelModality.Image], output: [ModelModality.Text] },
    });
    expect(result.models[1].inputCostPerToken).toBeUndefined();
    expect(result.models[1].modalities).toBeUndefined();
  });

  it('detects VOIGHT_API_KEY from the environment', () => {
    mockGetEffectiveEnvironmentVariable.mockReturnValue({ value: 'k', source: 'env' });
    expect(voightProviderStrategy.hasEnvVars(settings)).toBe(true);
    mockGetEffectiveEnvironmentVariable.mockReturnValue(undefined);
    expect(voightProviderStrategy.hasEnvVars(settings)).toBe(false);
  });

  it('maps Aider models through the OpenAI-compatible prefix and Voight base URL', () => {
    const mapping = voightProviderStrategy.getAiderMapping(profile, 'qwen/qwen3.8-27b', settings, '/project');
    expect(mapping).toEqual({
      modelName: 'openai/qwen/qwen3.8-27b',
      environmentVariables: { OPENAI_API_KEY: 'test-key', OPENAI_API_BASE: 'https://gateway.voight.xyz/v1' },
    });
  });
});
