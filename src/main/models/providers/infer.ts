import { Model, ProviderProfile, SettingsData } from '@common/types';
import { InferProvider, isInferProvider } from '@common/agent';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';

import { getDefaultModelInfo, getDefaultUsageReport } from './default';

import type { LanguageModel } from 'ai';

import { AIDER_DESK_TITLE, AIDER_DESK_WEBSITE } from '@/constants';
import { AiderModelMapping, LlmProviderStrategy, LoadModelsResponse } from '@/models';
import logger from '@/logger';
import { getEffectiveEnvironmentVariable } from '@/utils';

const INFER_BASE_URL = 'https://infer.flow7.org/v1';
// Aider inherits the process environment, so OPENAI_API_KEY is always set here and never falls back to another vendor's key.
const INFER_AIDER_PLACEHOLDER_KEY = 'infer';

interface InferPrice {
  kind?: string;
  input_per_million_usd?: number;
  cached_input_per_million_usd?: number;
  output_per_million_usd?: number;
}

interface InferModel {
  id: string;
  relay?: InferPrice;
}

interface InferModelsResponse {
  data?: InferModel[];
}

const parsePrice = (usdPerMillionTokens: number | undefined): number | undefined => {
  if (typeof usdPerMillionTokens !== 'number' || !Number.isFinite(usdPerMillionTokens) || usdPerMillionTokens <= 0) {
    return undefined;
  }
  return usdPerMillionTokens / 1e6;
};

const isTextModel = (model: InferModel): boolean => !model.relay?.kind?.endsWith('_generation');

const toModel = (model: InferModel, profileId: string): Model => {
  return {
    id: model.id,
    providerId: profileId,
    inputCostPerToken: parsePrice(model.relay?.input_per_million_usd),
    outputCostPerToken: parsePrice(model.relay?.output_per_million_usd),
    cacheReadInputTokenCost: parsePrice(model.relay?.cached_input_per_million_usd),
  } satisfies Model;
};

const getApiKey = (provider: InferProvider, settings: SettingsData, projectDir?: string): string | undefined =>
  provider.apiKey || getEffectiveEnvironmentVariable('INFER_API_KEY', settings, projectDir)?.value;

const loadInferModels = async (profile: ProviderProfile, settings: SettingsData): Promise<LoadModelsResponse> => {
  if (!isInferProvider(profile.provider)) {
    return { models: [], success: false };
  }

  const provider = profile.provider as InferProvider;
  const effectiveApiKey = getApiKey(provider, settings);

  if (!effectiveApiKey) {
    return { models: [], success: false };
  }

  try {
    const response = await fetch(`${INFER_BASE_URL}/models`, {
      headers: { Authorization: `Bearer ${effectiveApiKey}` },
    });
    if (!response.ok) {
      const errorMsg = `Infer models API response failed: ${response.status} ${response.statusText} ${await response.text()}`;
      logger.debug(errorMsg);
      return { models: [], success: false, error: errorMsg };
    }

    const data = (await response.json()) as InferModelsResponse;
    const models = data.data?.filter(isTextModel).map((model) => toModel(model, profile.id)) || [];

    logger.info(`Loaded ${models.length} Infer models for profile ${profile.id}`);
    return { models, success: true };
  } catch (error) {
    const errorMsg = typeof error === 'string' ? error : error instanceof Error ? error.message : 'Unknown error loading Infer models';
    logger.warn('Failed to fetch Infer models via API:', error);
    return { models: [], success: false, error: errorMsg };
  }
};

const hasInferEnvVars = (settings: SettingsData): boolean => {
  return !!getEffectiveEnvironmentVariable('INFER_API_KEY', settings)?.value;
};

const getInferAiderMapping = (provider: ProviderProfile, modelId: string, settings: SettingsData, projectDir: string): AiderModelMapping => {
  const inferProvider = provider.provider as InferProvider;

  return {
    modelName: `openai/${modelId}`,
    environmentVariables: {
      OPENAI_API_KEY: getApiKey(inferProvider, settings, projectDir) || INFER_AIDER_PLACEHOLDER_KEY,
      OPENAI_API_BASE: INFER_BASE_URL,
    },
  };
};

const createInferLlm = (profile: ProviderProfile, model: Model, settings: SettingsData, projectDir: string): LanguageModel => {
  const provider = profile.provider as InferProvider;
  let apiKey = provider.apiKey;

  if (!apiKey) {
    const effectiveVar = getEffectiveEnvironmentVariable('INFER_API_KEY', settings, projectDir);
    if (effectiveVar) {
      apiKey = effectiveVar.value;
      logger.debug(`Loaded INFER_API_KEY from ${effectiveVar.source}`);
    }
  }

  if (!apiKey) {
    throw new Error(`API key is required for ${provider.name}. Check Providers settings or Aider environment variables (INFER_API_KEY).`);
  }

  const compatibleProvider = createOpenAICompatible({
    name: provider.name,
    apiKey,
    baseURL: INFER_BASE_URL,
    headers: {
      ...profile.headers,
      'HTTP-Referer': AIDER_DESK_WEBSITE,
      'X-Title': AIDER_DESK_TITLE,
    },
  });
  return compatibleProvider(model.id);
};

export const inferProviderStrategy: LlmProviderStrategy = {
  createLlm: createInferLlm,
  getUsageReport: getDefaultUsageReport,

  loadModels: loadInferModels,
  hasEnvVars: hasInferEnvVars,
  getAiderMapping: getInferAiderMapping,
  getModelInfo: getDefaultModelInfo,
};
