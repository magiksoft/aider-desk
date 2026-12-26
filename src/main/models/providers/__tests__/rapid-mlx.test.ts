import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { getDefaultProviderParams } from '@common/agent';
import { ModelModality, ProviderProfile } from '@common/types';

import { createRapidMlxLlm, getRapidMlxAiderMapping, hasRapidMlxEnvVars, loadRapidMlxModels } from '../rapid-mlx';

import { createMockSettings } from '@/__tests__/mocks/settings';
import { getEffectiveEnvironmentVariable } from '@/utils';

vi.mock('@/utils', () => ({ getEffectiveEnvironmentVariable: vi.fn() }));
vi.mock('@ai-sdk/openai-compatible', () => ({ createOpenAICompatible: vi.fn() }));
vi.mock('@/logger');

const createProfile = (baseUrl = ''): ProviderProfile => ({
  id: 'rapid-mlx-test',
  provider: { name: 'rapid-mlx', baseUrl },
});

const settings = createMockSettings();
const mockFetch = vi.fn<typeof fetch>();
const mockEnv = vi.mocked(getEffectiveEnvironmentVariable);

beforeEach(() => {
  vi.clearAllMocks();
  mockEnv.mockReset();
  mockFetch.mockReset().mockImplementation(async () => Response.json({ data: [] }));
  vi.stubGlobal('fetch', mockFetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('loadRapidMlxModels', () => {
  it('uses the default base URL when the profile and environment provide no URL', async () => {
    const profile = { id: 'rapid-mlx-test', provider: getDefaultProviderParams('rapid-mlx') } as ProviderProfile;

    await loadRapidMlxModels(profile, settings);

    expect(hasRapidMlxEnvVars(settings)).toBe(false);
    expect(mockFetch).toHaveBeenCalledWith('http://localhost:8000/v1/models');
  });

  it('falls back to the environment URL when the profile URL is empty', async () => {
    mockEnv.mockReturnValue({ value: 'http://rapid-mlx.local/v1/', source: 'process.env' });

    await loadRapidMlxModels(createProfile(' '), settings);

    expect(hasRapidMlxEnvVars(settings)).toBe(true);
    expect(mockEnv).toHaveBeenCalledWith('RAPID_MLX_API_BASE', settings, undefined);
    expect(mockFetch).toHaveBeenCalledWith('http://rapid-mlx.local/v1/models');
  });

  it('prefers the profile URL and strips whitespace and trailing slashes', async () => {
    mockEnv.mockReturnValue({ value: 'http://rapid-mlx.local/v1', source: 'process.env' });

    await loadRapidMlxModels(createProfile(' http://localhost:9000/v1/// '), settings);

    expect(mockFetch).toHaveBeenCalledWith('http://localhost:9000/v1/models');
  });

  it('maps chat model metadata and filters out rerank models', async () => {
    mockFetch.mockResolvedValueOnce(
      Response.json({
        data: [
          { id: 'qwen', capabilities: ['text', 'vision', 'tools'], context_window: 262144, max_model_len: 32768 },
          { id: 'text-only', capabilities: ['text'], context_window: 8192, max_model_len: null },
          { id: 'reranker', capabilities: ['rerank'], context_window: null },
          { id: 'bare', context_window: null, max_model_len: null },
          { id: 'legacy', capabilities: 'text' },
        ],
      }),
    );

    expect(await loadRapidMlxModels(createProfile(), settings)).toStrictEqual({
      models: [
        {
          id: 'qwen',
          providerId: 'rapid-mlx-test',
          maxInputTokens: 32768,
          supportsTools: true,
          modalities: { input: [ModelModality.Text, ModelModality.Image], output: [ModelModality.Text] },
        },
        {
          id: 'text-only',
          providerId: 'rapid-mlx-test',
          maxInputTokens: 8192,
          supportsTools: false,
          modalities: { input: [ModelModality.Text], output: [ModelModality.Text] },
        },
        { id: 'bare', providerId: 'rapid-mlx-test', maxInputTokens: undefined, supportsTools: undefined, modalities: undefined },
        { id: 'legacy', providerId: 'rapid-mlx-test', maxInputTokens: undefined, supportsTools: undefined, modalities: undefined },
      ],
      success: true,
    });
  });

  it('includes the status and body in HTTP errors', async () => {
    mockFetch.mockResolvedValueOnce(new Response('Server unavailable', { status: 503, statusText: 'Service Unavailable' }));

    expect(await loadRapidMlxModels(createProfile(), settings)).toEqual({
      models: [],
      success: false,
      error: 'Rapid-MLX models API response failed: 503 Service Unavailable Server unavailable',
    });
  });

  it('returns a fetch rejection as an error', async () => {
    mockFetch.mockRejectedValueOnce(new TypeError('fetch failed'));

    expect(await loadRapidMlxModels(createProfile(), settings)).toEqual({ models: [], success: false, error: 'fetch failed' });
  });
});

it('maps Aider models to OpenAI with the resolved URL and placeholder key', () => {
  mockEnv.mockReturnValue({ value: 'http://rapid-mlx.local/v1/', source: 'process.env' });

  expect(getRapidMlxAiderMapping(createProfile(), 'mlx-community/qwen', settings, '/project')).toEqual({
    modelName: 'openai/mlx-community/qwen',
    environmentVariables: { OPENAI_API_BASE: 'http://rapid-mlx.local/v1', OPENAI_API_KEY: 'rapid-mlx' },
  });
  expect(mockEnv).toHaveBeenCalledWith('RAPID_MLX_API_BASE', settings, '/project');
});

it('creates a keyless agent model with profile headers and usage reporting', () => {
  const compatibleModel = vi.fn();
  vi.mocked(createOpenAICompatible).mockReturnValue(compatibleModel as unknown as ReturnType<typeof createOpenAICompatible>);
  const profile = { ...createProfile('http://localhost:9000/v1/'), headers: { 'X-Test': 'test' } };

  createRapidMlxLlm(profile, { id: 'qwen', providerId: profile.id }, settings, '/project');

  expect(createOpenAICompatible).toHaveBeenCalledWith({
    name: 'rapid-mlx',
    baseURL: 'http://localhost:9000/v1',
    headers: profile.headers,
    includeUsage: true,
  });
  expect(compatibleModel).toHaveBeenCalledWith('qwen');
});
