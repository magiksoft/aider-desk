import { afterEach, describe, expect, it, vi } from 'vitest';
import { ModelModality, ProviderProfile, SettingsData } from '@common/types';

const mockGetEffectiveEnvironmentVariable = vi.fn();

vi.mock('@/utils', () => ({
  getEffectiveEnvironmentVariable: (...args: unknown[]) => mockGetEffectiveEnvironmentVariable(...args),
}));

vi.mock('@/logger');

import { hopscotchProviderStrategy } from '../hopscotch';

const profile = {
  id: 'hopscotch-test',
  provider: { name: 'hopscotch', apiKey: 'test-key' },
} as unknown as ProviderProfile;

const settings = { aider: { environmentVariables: '', options: '' } } as unknown as SettingsData;

describe('hopscotch provider', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    mockGetEffectiveEnvironmentVariable.mockReset();
  });

  it('maps /v1/models metadata into Model fields and keeps only chat models', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [
          {
            id: 'z-ai/glm-5.3',
            uniblock: {
              context_window_tokens: 1000000,
              max_output_tokens: 128000,
              modalities_in: ['text', 'image'],
              endpoint_families: ['chat_completions'],
            },
          },
          { id: 'example/text-embedding', uniblock: { endpoint_families: ['embeddings'] } },
          { id: 'bare/model' },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await hopscotchProviderStrategy.loadModels!(profile, settings);

    expect(fetchMock).toHaveBeenCalledWith('https://api.hopscotchlabs.ai/v1/models', { headers: { Authorization: 'Bearer test-key' } });
    expect(result.success).toBe(true);
    expect(result.models.map((model) => model.id)).toEqual(['z-ai/glm-5.3', 'bare/model']);
    expect(result.models[0]).toEqual({
      id: 'z-ai/glm-5.3',
      providerId: 'hopscotch-test',
      maxInputTokens: 1000000,
      maxOutputTokensLimit: 128000,
      modalities: { input: [ModelModality.Text, ModelModality.Image], output: [ModelModality.Text] },
    });
    expect(result.models[1].maxInputTokens).toBeUndefined();
    expect(result.models[1].modalities).toBeUndefined();
  });

  it('detects HOPSCOTCH_API_KEY from the environment', () => {
    mockGetEffectiveEnvironmentVariable.mockReturnValue({ value: 'k', source: 'env' });
    expect(hopscotchProviderStrategy.hasEnvVars(settings)).toBe(true);
    mockGetEffectiveEnvironmentVariable.mockReturnValue(undefined);
    expect(hopscotchProviderStrategy.hasEnvVars(settings)).toBe(false);
  });

  it('maps Aider models through the OpenAI-compatible prefix and Hopscotch base URL', () => {
    const mapping = hopscotchProviderStrategy.getAiderMapping(profile, 'z-ai/glm-5.3', settings, '/project');
    expect(mapping).toEqual({
      modelName: 'openai/z-ai/glm-5.3',
      environmentVariables: { OPENAI_API_KEY: 'test-key', OPENAI_API_BASE: 'https://api.hopscotchlabs.ai/v1' },
    });
  });
});
