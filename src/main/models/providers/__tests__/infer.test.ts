import { afterEach, describe, expect, it, vi } from 'vitest';
import { Model, ProviderProfile, SettingsData } from '@common/types';
import { DEFAULT_PROVIDER_MODELS } from '@common/agent';
import { findDefaultAiderModel } from '@common/aider';

const mockGetEffectiveEnvironmentVariable = vi.fn();

vi.mock('@/utils', () => ({
  getEffectiveEnvironmentVariable: (...args: unknown[]) => mockGetEffectiveEnvironmentVariable(...args),
}));

vi.mock('@/logger');

import { inferProviderStrategy } from '../infer';

const profile = {
  id: 'infer-test',
  provider: { name: 'infer', apiKey: 'test-key' },
} as unknown as ProviderProfile;

const keylessProfile = {
  id: 'infer-test',
  provider: { name: 'infer', apiKey: '' },
} as unknown as ProviderProfile;

const model = { id: 'infer/gpt-6.2-sol:low-cost', providerId: 'infer-test' } as Model;

const settings = { aider: { environmentVariables: '', options: '' } } as unknown as SettingsData;

const openAiKeyOnly = (key: string) => (key === 'OPENAI_API_KEY' ? { value: 'sk-openai', source: 'env' } : undefined);

describe('infer provider', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    mockGetEffectiveEnvironmentVariable.mockReset();
  });

  it('maps /v1/models prices into Model fields and skips generation models', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        object: 'list',
        data: [
          {
            id: 'infer/claude-sonnet-5-5:low-cost',
            object: 'model',
            created: 1,
            owned_by: 'infer',
            relay: {
              name: 'claude-sonnet-5-5',
              kind: 'exact',
              tier: 'low-cost',
              input_per_million_usd: 2,
              cached_input_per_million_usd: 0.5,
              output_per_million_usd: 10,
              generation: null,
            },
          },
          {
            id: 'infer/gpt-image-2:stable',
            object: 'model',
            created: 1,
            owned_by: 'infer',
            relay: {
              name: 'gpt-image-2',
              kind: 'image_generation',
              tier: 'stable',
              input_per_million_usd: 0,
              cached_input_per_million_usd: 0,
              output_per_million_usd: 0,
              generation: null,
            },
          },
          {
            id: 'infer/kling-3.0:stable',
            object: 'model',
            created: 1,
            owned_by: 'infer',
            relay: {
              name: 'kling-3.0',
              kind: 'video_generation',
              tier: 'stable',
              input_per_million_usd: 0,
              cached_input_per_million_usd: 0,
              output_per_million_usd: 0,
              generation: { unit: 'generated_second', prices: { '720p': 0.1 } },
            },
          },
          { id: 'bare/model' },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await inferProviderStrategy.loadModels!(profile, settings);

    expect(fetchMock).toHaveBeenCalledWith('https://infer.flow7.org/v1/models', { headers: { Authorization: 'Bearer test-key' } });
    expect(result.success).toBe(true);
    expect(result.models.map((m) => m.id)).toEqual(['infer/claude-sonnet-5-5:low-cost', 'bare/model']);
    expect(result.models[0]).toEqual({
      id: 'infer/claude-sonnet-5-5:low-cost',
      providerId: 'infer-test',
      inputCostPerToken: 0.000002,
      outputCostPerToken: 0.00001,
      cacheReadInputTokenCost: 0.0000005,
    });
    expect(result.models[1].inputCostPerToken).toBeUndefined();
  });

  it('loads no models and sends no request without an Infer key', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    mockGetEffectiveEnvironmentVariable.mockImplementation(openAiKeyOnly);

    await expect(inferProviderStrategy.loadModels!(keylessProfile, settings)).resolves.toEqual({ models: [], success: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('detects INFER_API_KEY from the environment', () => {
    mockGetEffectiveEnvironmentVariable.mockReturnValue({ value: 'k', source: 'env' });
    expect(inferProviderStrategy.hasEnvVars(settings)).toBe(true);
    mockGetEffectiveEnvironmentVariable.mockReturnValue(undefined);
    expect(inferProviderStrategy.hasEnvVars(settings)).toBe(false);
  });

  it('maps Aider models through the OpenAI-compatible prefix and Infer base URL', () => {
    const mapping = inferProviderStrategy.getAiderMapping(profile, 'infer/gpt-6.2-sol:low-cost', settings, '/project');
    expect(mapping).toEqual({
      modelName: 'openai/infer/gpt-6.2-sol:low-cost',
      environmentVariables: { OPENAI_API_KEY: 'test-key', OPENAI_API_BASE: 'https://infer.flow7.org/v1' },
    });
  });

  it('always sets the Aider OPENAI_API_KEY from Infer settings, never from another key', () => {
    mockGetEffectiveEnvironmentVariable.mockImplementation((key: string) =>
      key === 'INFER_API_KEY' ? { value: 'env-infer-key', source: 'env' } : openAiKeyOnly(key),
    );
    expect(inferProviderStrategy.getAiderMapping(keylessProfile, 'm', settings, '/project').environmentVariables.OPENAI_API_KEY).toBe('env-infer-key');

    mockGetEffectiveEnvironmentVariable.mockImplementation(openAiKeyOnly);
    expect(inferProviderStrategy.getAiderMapping(keylessProfile, 'm', settings, '/project').environmentVariables).toEqual({
      OPENAI_API_KEY: 'infer',
      OPENAI_API_BASE: 'https://infer.flow7.org/v1',
    });
    expect(mockGetEffectiveEnvironmentVariable.mock.calls.map(([key]) => key)).toEqual(['INFER_API_KEY', 'INFER_API_KEY']);
  });

  it('throws the missing API key error in agent mode without an Infer key', () => {
    mockGetEffectiveEnvironmentVariable.mockImplementation(openAiKeyOnly);

    expect(() => inferProviderStrategy.createLlm(keylessProfile, model, settings, '/project')).toThrow(
      'API key is required for infer. Check Providers settings or Aider environment variables (INFER_API_KEY).',
    );
    expect(mockGetEffectiveEnvironmentVariable.mock.calls.map(([key]) => key)).toEqual(['INFER_API_KEY']);
  });

  it('recommends infer/gpt-6.2-sol:low-cost as the default model even when it is not listed first', () => {
    expect(DEFAULT_PROVIDER_MODELS.infer).toBe('infer/gpt-6.2-sol:low-cost');
    const models = [
      { id: 'infer/claude-fable-5:balanced', providerId: 'infer-test' },
      { id: 'infer/gpt-6.2-sol:low-cost', providerId: 'infer-test' },
    ] as Model[];
    expect(findDefaultAiderModel([profile], models)).toBe('infer-test/infer/gpt-6.2-sol:low-cost');
  });

  it('creates an OpenAI-compatible model with the Infer key', () => {
    const llm = inferProviderStrategy.createLlm(profile, model, settings, '/project');
    expect(llm).toMatchObject({ modelId: 'infer/gpt-6.2-sol:low-cost' });
    expect(mockGetEffectiveEnvironmentVariable).not.toHaveBeenCalled();
  });
});
