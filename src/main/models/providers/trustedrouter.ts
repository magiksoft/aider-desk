import { Model, ModelModality, ProviderProfile, SettingsData } from '@common/types';
import { isTrustedRouterProvider, TrustedRouterProvider } from '@common/agent';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';

import { getDefaultModelInfo, getDefaultUsageReport } from './default';

import type { LanguageModel } from 'ai';

import { AIDER_DESK_TITLE, AIDER_DESK_WEBSITE } from '@/constants';
import { AiderModelMapping, LlmProviderStrategy, LoadModelsResponse } from '@/models';
import logger from '@/logger';
import { getEffectiveEnvironmentVariable } from '@/utils';

const TRUSTEDROUTER_BASE_URL = 'https://api.trustedrouter.com/v1';
const TRUSTEDROUTER_MODELS_URL = `${TRUSTEDROUTER_BASE_URL}/models?output_modalities=text`;

interface TrustedRouterPricing {
  prompt?: string;
  completion?: string;
  input_cache_read?: string;
  input_cache_write?: string;
}

interface TrustedRouterModel {
  id: string;
  context_length?: number | null;
  top_provider?: { max_completion_tokens?: number | null };
  pricing?: TrustedRouterPricing;
  architecture?: { input_modalities?: string[] };
  trustedrouter?: { supports_chat?: boolean };
}

interface TrustedRouterModelsResponse {
  data?: TrustedRouterModel[];
}

// Prices are decimal strings in dollars per token
const parsePrice = (value: string | undefined): number | undefined => {
  const price = Number(value);
  return Number.isFinite(price) && price > 0 ? price : undefined;
};

const MODALITY_MAP: Record<string, ModelModality> = {
  text: ModelModality.Text,
  image: ModelModality.Image,
  audio: ModelModality.Audio,
  video: ModelModality.Video,
  pdf: ModelModality.Pdf,
};

const parseModalities = (values: string[] | undefined): ModelModality[] =>
  (values ?? []).map((value) => MODALITY_MAP[value]).filter((value): value is ModelModality => value !== undefined);

const toModel = (model: TrustedRouterModel, profileId: string): Model => {
  const input = parseModalities(model.architecture?.input_modalities);

  return {
    id: model.id,
    providerId: profileId,
    maxInputTokens: model.context_length ?? undefined,
    maxOutputTokensLimit: model.top_provider?.max_completion_tokens ?? undefined,
    inputCostPerToken: parsePrice(model.pricing?.prompt),
    outputCostPerToken: parsePrice(model.pricing?.completion),
    cacheReadInputTokenCost: parsePrice(model.pricing?.input_cache_read),
    cacheWriteInputTokenCost: parsePrice(model.pricing?.input_cache_write),
    modalities: input.length > 0 ? { input, output: [ModelModality.Text] } : undefined,
  } satisfies Model;
};

const loadTrustedRouterModels = async (profile: ProviderProfile, settings: SettingsData): Promise<LoadModelsResponse> => {
  if (!isTrustedRouterProvider(profile.provider)) {
    return { models: [], success: false };
  }

  const provider = profile.provider as TrustedRouterProvider;
  const apiKey = provider.apiKey || '';

  const apiKeyEnv = getEffectiveEnvironmentVariable('TRUSTEDROUTER_API_KEY', settings);

  const effectiveApiKey = apiKey || apiKeyEnv?.value;

  if (!effectiveApiKey) {
    return { models: [], success: false };
  }

  try {
    // The catalog is public, so the API key is not sent. output_modalities leaves out most image, audio and embedding models
    const response = await fetch(TRUSTEDROUTER_MODELS_URL);
    if (!response.ok) {
      const errorMsg = `TrustedRouter models API response failed: ${response.status} ${response.statusText} ${await response.text()}`;
      logger.debug(errorMsg);
      return { models: [], success: false, error: errorMsg };
    }

    const data = (await response.json()) as TrustedRouterModelsResponse;
    // A few text models are helpers that do not accept chat requests
    const models = data.data?.filter((model) => model.trustedrouter?.supports_chat !== false).map((model) => toModel(model, profile.id)) || [];

    logger.info(`Loaded ${models.length} TrustedRouter models for profile ${profile.id}`);
    return { models, success: true };
  } catch (error) {
    const errorMsg = typeof error === 'string' ? error : error instanceof Error ? error.message : 'Unknown error loading TrustedRouter models';
    logger.warn('Failed to fetch TrustedRouter models via API:', error);
    return { models: [], success: false, error: errorMsg };
  }
};

const hasTrustedRouterEnvVars = (settings: SettingsData): boolean => {
  return !!getEffectiveEnvironmentVariable('TRUSTEDROUTER_API_KEY', settings)?.value;
};

const getTrustedRouterAiderMapping = (provider: ProviderProfile, modelId: string, settings: SettingsData, projectDir: string): AiderModelMapping => {
  const trustedRouterProvider = provider.provider as TrustedRouterProvider;
  const envVars: Record<string, string> = {};

  if (trustedRouterProvider.apiKey) {
    envVars.OPENAI_API_KEY = trustedRouterProvider.apiKey;
  } else {
    const effectiveVar = getEffectiveEnvironmentVariable('TRUSTEDROUTER_API_KEY', settings, projectDir);
    if (effectiveVar) {
      envVars.OPENAI_API_KEY = effectiveVar.value;
    }
  }

  envVars.OPENAI_API_BASE = TRUSTEDROUTER_BASE_URL;

  return {
    modelName: `openai/${modelId}`,
    environmentVariables: envVars,
  };
};

const createTrustedRouterLlm = (profile: ProviderProfile, model: Model, settings: SettingsData, projectDir: string): LanguageModel => {
  const provider = profile.provider as TrustedRouterProvider;
  let apiKey = provider.apiKey;

  if (!apiKey) {
    const effectiveVar = getEffectiveEnvironmentVariable('TRUSTEDROUTER_API_KEY', settings, projectDir);
    if (effectiveVar) {
      apiKey = effectiveVar.value;
      logger.debug(`Loaded TRUSTEDROUTER_API_KEY from ${effectiveVar.source}`);
    }
  }

  if (!apiKey) {
    throw new Error(`API key is required for ${provider.name}. Check Providers settings or Aider environment variables (TRUSTEDROUTER_API_KEY).`);
  }

  const compatibleProvider = createOpenAICompatible({
    name: provider.name,
    apiKey,
    baseURL: TRUSTEDROUTER_BASE_URL,
    includeUsage: true,
    headers: {
      ...profile.headers,
      'HTTP-Referer': AIDER_DESK_WEBSITE,
      'X-Title': AIDER_DESK_TITLE,
    },
  });
  return compatibleProvider(model.id);
};

export const trustedRouterProviderStrategy: LlmProviderStrategy = {
  createLlm: createTrustedRouterLlm,
  getUsageReport: getDefaultUsageReport,

  loadModels: loadTrustedRouterModels,
  hasEnvVars: hasTrustedRouterEnvVars,
  getAiderMapping: getTrustedRouterAiderMapping,
  getModelInfo: getDefaultModelInfo,
};
