import { Model, ModelModality, ProviderProfile, SettingsData } from '@common/types';
import { isAigrowProvider, AigrowProvider } from '@common/agent';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';

import { getDefaultModelInfo, getDefaultUsageReport } from './default';

import type { LanguageModel } from 'ai';

import { AIDER_DESK_TITLE, AIDER_DESK_WEBSITE } from '@/constants';
import { AiderModelMapping, LlmProviderStrategy, LoadModelsResponse } from '@/models';
import logger from '@/logger';
import { getEffectiveEnvironmentVariable } from '@/utils';

const AIGROW_BASE_URL = 'https://aigrow.gg/v1';
// LiteLLM falls back to OPENAI_API_KEY when the proxy key is empty, so Aider always needs a non-empty one
const AIGROW_AIDER_MISSING_KEY = 'AIGROW_API_KEY-is-not-set';

interface AigrowPricing {
  prompt?: string;
  completion?: string;
  input_cache_read?: string;
  input_cache_write?: string;
}

interface AigrowModel {
  id: string;
  context_length?: number;
  context_window?: number;
  top_provider?: { max_completion_tokens?: number };
  architecture?: { input_modalities?: string[]; output_modalities?: string[] };
  pricing?: AigrowPricing;
}

interface AigrowModelsResponse {
  data?: AigrowModel[];
}

// Pricing values are already per-token prices in USD, returned as strings
const parsePrice = (price: string | undefined): number | undefined => {
  if (!price) {
    return undefined;
  }
  const value = Number(price);
  return Number.isFinite(value) && value > 0 ? value : undefined;
};

// AIGROW calls documents "file"
const MODALITY_MAP: Record<string, ModelModality> = {
  text: ModelModality.Text,
  image: ModelModality.Image,
  file: ModelModality.Pdf,
};

const parseModalities = (values: string[] | undefined): ModelModality[] =>
  (values ?? []).map((value) => MODALITY_MAP[value]).filter((value): value is ModelModality => value !== undefined);

const toModel = (model: AigrowModel, profileId: string): Model => {
  const input = parseModalities(model.architecture?.input_modalities);
  const output = parseModalities(model.architecture?.output_modalities);

  return {
    id: model.id,
    providerId: profileId,
    maxInputTokens: model.context_length ?? model.context_window,
    maxOutputTokensLimit: model.top_provider?.max_completion_tokens,
    inputCostPerToken: parsePrice(model.pricing?.prompt),
    outputCostPerToken: parsePrice(model.pricing?.completion),
    cacheWriteInputTokenCost: parsePrice(model.pricing?.input_cache_write),
    cacheReadInputTokenCost: parsePrice(model.pricing?.input_cache_read),
    modalities: input.length > 0 || output.length > 0 ? { input, output } : undefined,
  } satisfies Model;
};

const loadAigrowModels = async (profile: ProviderProfile, settings: SettingsData): Promise<LoadModelsResponse> => {
  if (!isAigrowProvider(profile.provider)) {
    return { models: [], success: false };
  }

  const provider = profile.provider as AigrowProvider;
  const apiKey = provider.apiKey || '';

  const apiKeyEnv = getEffectiveEnvironmentVariable('AIGROW_API_KEY', settings);

  const effectiveApiKey = apiKey || apiKeyEnv?.value;

  if (!effectiveApiKey) {
    return { models: [], success: false };
  }

  try {
    const response = await fetch(`${AIGROW_BASE_URL}/models`, {
      headers: { Authorization: `Bearer ${effectiveApiKey}` },
    });
    if (!response.ok) {
      const errorMsg = `AIGROW models API response failed: ${response.status} ${response.statusText} ${await response.text()}`;
      logger.debug(errorMsg);
      return { models: [], success: false, error: errorMsg };
    }

    const data = (await response.json()) as AigrowModelsResponse;
    const models = data.data?.map((model) => toModel(model, profile.id)) || [];

    logger.info(`Loaded ${models.length} AIGROW models for profile ${profile.id}`);
    return { models, success: true };
  } catch (error) {
    const errorMsg = typeof error === 'string' ? error : error instanceof Error ? error.message : 'Unknown error loading AIGROW models';
    logger.warn('Failed to fetch AIGROW models via API:', error);
    return { models: [], success: false, error: errorMsg };
  }
};

const hasAigrowEnvVars = (settings: SettingsData): boolean => {
  return !!getEffectiveEnvironmentVariable('AIGROW_API_KEY', settings)?.value;
};

const getAigrowAiderMapping = (provider: ProviderProfile, modelId: string, settings: SettingsData, projectDir: string): AiderModelMapping => {
  const aigrowProvider = provider.provider as AigrowProvider;
  const apiKey = aigrowProvider.apiKey || getEffectiveEnvironmentVariable('AIGROW_API_KEY', settings, projectDir)?.value;

  // Aider loads the project's .env over the environment it is started with. With the openai/ prefix, an OPENAI_API_KEY
  // found there would be sent to AIGROW. The litellm_proxy/ prefix reads its own two variables instead.
  return {
    modelName: `litellm_proxy/${modelId}`,
    environmentVariables: {
      LITELLM_PROXY_API_BASE: AIGROW_BASE_URL,
      LITELLM_PROXY_API_KEY: apiKey || AIGROW_AIDER_MISSING_KEY,
    },
  };
};

const createAigrowLlm = (profile: ProviderProfile, model: Model, settings: SettingsData, projectDir: string): LanguageModel => {
  const provider = profile.provider as AigrowProvider;
  let apiKey = provider.apiKey;

  if (!apiKey) {
    const effectiveVar = getEffectiveEnvironmentVariable('AIGROW_API_KEY', settings, projectDir);
    if (effectiveVar) {
      apiKey = effectiveVar.value;
      logger.debug(`Loaded AIGROW_API_KEY from ${effectiveVar.source}`);
    }
  }

  if (!apiKey) {
    throw new Error(`API key is required for ${provider.name}. Check Providers settings or Aider environment variables (AIGROW_API_KEY).`);
  }

  const compatibleProvider = createOpenAICompatible({
    name: provider.name,
    apiKey,
    baseURL: AIGROW_BASE_URL,
    headers: {
      ...profile.headers,
      'HTTP-Referer': AIDER_DESK_WEBSITE,
      'X-Title': AIDER_DESK_TITLE,
    },
  });
  return compatibleProvider(model.id);
};

export const aigrowProviderStrategy: LlmProviderStrategy = {
  createLlm: createAigrowLlm,
  getUsageReport: getDefaultUsageReport,

  loadModels: loadAigrowModels,
  hasEnvVars: hasAigrowEnvVars,
  getAiderMapping: getAigrowAiderMapping,
  getModelInfo: getDefaultModelInfo,
};
