import { Model, ModelModality, ProviderProfile, SettingsData } from '@common/types';
import { isVoightProvider, VoightProvider } from '@common/agent';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';

import { getDefaultModelInfo, getDefaultUsageReport } from './default';

import type { LanguageModel } from 'ai';

import { AIDER_DESK_TITLE, AIDER_DESK_WEBSITE } from '@/constants';
import { AiderModelMapping, LlmProviderStrategy, LoadModelsResponse } from '@/models';
import logger from '@/logger';
import { getEffectiveEnvironmentVariable } from '@/utils';

const VOIGHT_BASE_URL = 'https://gateway.voight.xyz/v1';

interface VoightPricing {
  prompt?: string;
  completion?: string;
  input_cache_read?: string;
  input_cache_write?: string;
}

interface VoightModel {
  id: string;
  context_length?: number;
  max_output_tokens?: number;
  architecture?: {
    input_modalities?: string[];
    output_modalities?: string[];
  };
  pricing?: VoightPricing;
}

interface VoightModelsResponse {
  data?: VoightModel[];
}

// Pricing values are already per-token prices, returned as strings
const parsePrice = (price: string | undefined): number | undefined => {
  if (!price) {
    return undefined;
  }
  const value = Number(price);
  return Number.isFinite(value) && value > 0 ? value : undefined;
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

const toModel = (model: VoightModel, profileId: string): Model => {
  const input = parseModalities(model.architecture?.input_modalities);
  const output = parseModalities(model.architecture?.output_modalities);

  return {
    id: model.id,
    providerId: profileId,
    maxInputTokens: model.context_length,
    maxOutputTokensLimit: model.max_output_tokens,
    inputCostPerToken: parsePrice(model.pricing?.prompt),
    outputCostPerToken: parsePrice(model.pricing?.completion),
    cacheWriteInputTokenCost: parsePrice(model.pricing?.input_cache_write),
    cacheReadInputTokenCost: parsePrice(model.pricing?.input_cache_read),
    modalities: input.length > 0 || output.length > 0 ? { input, output } : undefined,
  } satisfies Model;
};

const loadVoightModels = async (profile: ProviderProfile, settings: SettingsData): Promise<LoadModelsResponse> => {
  if (!isVoightProvider(profile.provider)) {
    return { models: [], success: false };
  }

  const provider = profile.provider as VoightProvider;
  const apiKey = provider.apiKey || '';

  const apiKeyEnv = getEffectiveEnvironmentVariable('VOIGHT_API_KEY', settings);

  const effectiveApiKey = apiKey || apiKeyEnv?.value;

  if (!effectiveApiKey) {
    return { models: [], success: false };
  }

  try {
    const response = await fetch(`${VOIGHT_BASE_URL}/models`, {
      headers: { Authorization: `Bearer ${effectiveApiKey}` },
    });
    if (!response.ok) {
      const errorMsg = `Voight models API response failed: ${response.status} ${response.statusText} ${await response.text()}`;
      logger.debug(errorMsg);
      return { models: [], success: false, error: errorMsg };
    }

    const data = (await response.json()) as VoightModelsResponse;
    const models = data.data?.map((model) => toModel(model, profile.id)) || [];

    logger.info(`Loaded ${models.length} Voight models for profile ${profile.id}`);
    return { models, success: true };
  } catch (error) {
    const errorMsg = typeof error === 'string' ? error : error instanceof Error ? error.message : 'Unknown error loading Voight models';
    logger.warn('Failed to fetch Voight models via API:', error);
    return { models: [], success: false, error: errorMsg };
  }
};

const hasVoightEnvVars = (settings: SettingsData): boolean => {
  return !!getEffectiveEnvironmentVariable('VOIGHT_API_KEY', settings)?.value;
};

const getVoightAiderMapping = (provider: ProviderProfile, modelId: string, settings: SettingsData, projectDir: string): AiderModelMapping => {
  const voightProvider = provider.provider as VoightProvider;
  const envVars: Record<string, string> = {};

  if (voightProvider.apiKey) {
    envVars.OPENAI_API_KEY = voightProvider.apiKey;
  } else {
    const effectiveVar = getEffectiveEnvironmentVariable('VOIGHT_API_KEY', settings, projectDir);
    if (effectiveVar) {
      envVars.OPENAI_API_KEY = effectiveVar.value;
    }
  }

  envVars.OPENAI_API_BASE = VOIGHT_BASE_URL;

  return {
    modelName: `openai/${modelId}`,
    environmentVariables: envVars,
  };
};

const createVoightLlm = (profile: ProviderProfile, model: Model, settings: SettingsData, projectDir: string): LanguageModel => {
  const provider = profile.provider as VoightProvider;
  let apiKey = provider.apiKey;

  if (!apiKey) {
    const effectiveVar = getEffectiveEnvironmentVariable('VOIGHT_API_KEY', settings, projectDir);
    if (effectiveVar) {
      apiKey = effectiveVar.value;
      logger.debug(`Loaded VOIGHT_API_KEY from ${effectiveVar.source}`);
    }
  }

  if (!apiKey) {
    throw new Error(`API key is required for ${provider.name}. Check Providers settings or Aider environment variables (VOIGHT_API_KEY).`);
  }

  const compatibleProvider = createOpenAICompatible({
    name: provider.name,
    apiKey,
    baseURL: VOIGHT_BASE_URL,
    headers: {
      ...profile.headers,
      'HTTP-Referer': AIDER_DESK_WEBSITE,
      'X-Title': AIDER_DESK_TITLE,
    },
  });
  return compatibleProvider(model.id);
};

export const voightProviderStrategy: LlmProviderStrategy = {
  createLlm: createVoightLlm,
  getUsageReport: getDefaultUsageReport,

  loadModels: loadVoightModels,
  hasEnvVars: hasVoightEnvVars,
  getAiderMapping: getVoightAiderMapping,
  getModelInfo: getDefaultModelInfo,
};
