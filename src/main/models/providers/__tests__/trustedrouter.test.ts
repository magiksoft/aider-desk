import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateText, streamText } from 'ai';
import { Model, ModelModality, ProviderProfile, SettingsData } from '@common/types';

const mockGetEffectiveEnvironmentVariable = vi.fn();

vi.mock('@/utils', () => ({
  getEffectiveEnvironmentVariable: (...args: unknown[]) => mockGetEffectiveEnvironmentVariable(...args),
}));

vi.mock('@/logger');

import { trustedRouterProviderStrategy } from '../trustedrouter';

const profile = {
  id: 'trustedrouter-test',
  provider: { name: 'trustedrouter', apiKey: 'test-key' },
} as unknown as ProviderProfile;

const settings = { aider: { environmentVariables: '', options: '' } } as unknown as SettingsData;

describe('trustedrouter provider', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    mockGetEffectiveEnvironmentVariable.mockReset();
  });

  it('maps the public catalog into Model fields without sending the API key', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [
          {
            id: 'anthropic/claude-sonnet-5.6',
            context_length: 1000000,
            top_provider: { max_completion_tokens: 128000 },
            pricing: { prompt: '0.00000211', completion: '0.00001055', input_cache_read: '0.0000001055' },
            architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] },
          },
          { id: 'helper/no-chat', trustedrouter: { supports_chat: false } },
          { id: 'bare/model', context_length: null, top_provider: { max_completion_tokens: null } },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await trustedRouterProviderStrategy.loadModels!(profile, settings);

    expect(fetchMock.mock.calls).toEqual([['https://api.trustedrouter.com/v1/models?output_modalities=text']]);
    expect(result.success).toBe(true);
    expect(result.models.map((model) => model.id)).toEqual(['anthropic/claude-sonnet-5.6', 'bare/model']);
    expect(result.models[0]).toEqual({
      id: 'anthropic/claude-sonnet-5.6',
      providerId: 'trustedrouter-test',
      maxInputTokens: 1000000,
      maxOutputTokensLimit: 128000,
      inputCostPerToken: 0.00000211,
      outputCostPerToken: 0.00001055,
      cacheReadInputTokenCost: 0.0000001055,
      cacheWriteInputTokenCost: undefined,
      modalities: { input: [ModelModality.Text, ModelModality.Image], output: [ModelModality.Text] },
    });
    expect(result.models[1].maxInputTokens).toBeUndefined();
    expect(result.models[1].maxOutputTokensLimit).toBeUndefined();
    expect(result.models[1].inputCostPerToken).toBeUndefined();
    expect(result.models[1].modalities).toBeUndefined();
  });

  it('does not load models without an API key', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const result = await trustedRouterProviderStrategy.loadModels!(
      { ...profile, provider: { name: 'trustedrouter', apiKey: '' } } as ProviderProfile,
      settings,
    );

    expect(result.success).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends chat requests with the profile key and the app name', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          id: '1',
          object: 'chat.completion',
          created: 0,
          model: 'z-ai/glm-5.4',
          choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
        }),
        { headers: { 'content-type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const model = await trustedRouterProviderStrategy.createLlm(profile, { id: 'z-ai/glm-5.4', providerId: profile.id } as Model, settings, '/project');
    const { text } = await generateText({ model, prompt: 'hi' });

    expect(text).toBe('ok');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.trustedrouter.com/v1/chat/completions');
    const headers = new Headers(init.headers);
    expect(headers.get('authorization')).toBe('Bearer test-key');
    expect(headers.get('x-title')).toBe('AiderDesk');
  });

  it('asks for token usage when streaming', async () => {
    const chunk = { id: 'x', object: 'chat.completion.chunk', created: 0, model: 'z-ai/glm-5.4' };
    const events = [
      { ...chunk, choices: [{ index: 0, delta: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }] },
      { ...chunk, choices: [], usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 } },
    ];
    const body = events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n';
    const fetchMock = vi.fn().mockResolvedValue(new Response(body, { headers: { 'content-type': 'text/event-stream' } }));
    vi.stubGlobal('fetch', fetchMock);

    const model = await trustedRouterProviderStrategy.createLlm(profile, { id: 'z-ai/glm-5.4', providerId: profile.id } as Model, settings, '/project');
    const result = streamText({ model, prompt: 'hi' });

    expect(await result.text).toBe('ok');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).stream_options).toEqual({ include_usage: true });
    expect((await result.usage).outputTokens).toBe(2);
  });

  it('detects TRUSTEDROUTER_API_KEY from the environment', () => {
    mockGetEffectiveEnvironmentVariable.mockReturnValue({ value: 'k', source: 'env' });
    expect(trustedRouterProviderStrategy.hasEnvVars(settings)).toBe(true);
    mockGetEffectiveEnvironmentVariable.mockReturnValue(undefined);
    expect(trustedRouterProviderStrategy.hasEnvVars(settings)).toBe(false);
  });

  it('maps Aider models through the OpenAI-compatible prefix and TrustedRouter base URL', () => {
    expect(trustedRouterProviderStrategy.getAiderMapping(profile, 'z-ai/glm-5.4', settings, '/project')).toEqual({
      modelName: 'openai/z-ai/glm-5.4',
      environmentVariables: { OPENAI_API_KEY: 'test-key', OPENAI_API_BASE: 'https://api.trustedrouter.com/v1' },
    });
  });
});
