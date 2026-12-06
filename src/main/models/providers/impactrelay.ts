import { Model, ModelModality, ProviderProfile, SettingsData } from '@common/types';
import { isImpactRelayProvider, ImpactRelayProvider } from '@common/agent';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';

import { getDefaultModelInfo, getDefaultUsageReport } from './default';

import type { LanguageModel } from 'ai';

import { AIDER_DESK_TITLE, AIDER_DESK_WEBSITE } from '@/constants';
import { AiderModelMapping, LlmProviderStrategy, LoadModelsResponse } from '@/models';
import logger from '@/logger';
import { getEffectiveEnvironmentVariable } from '@/utils';

const IMPACT_RELAY_BASE_URL = 'https://api.impact-relay.com/v1';

interface ImpactRelayPricing {
  prompt?: string;
  completion?: string;
  input_cache_read?: string;
  input_cache_write?: string;
}

interface ImpactRelayArchitecture {
  input_modalities?: string[];
  output_modalities?: string[];
}

interface ImpactRelayModel {
  id: string;
  context_length?: number;
  max_output_tokens?: number;
  architecture?: ImpactRelayArchitecture;
  pricing_per_token?: ImpactRelayPricing;
}

interface ImpactRelayModelsResponse {
  data?: ImpactRelayModel[];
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

const toModel = (model: ImpactRelayModel, profileId: string): Model => {
  const input = parseModalities(model.architecture?.input_modalities);
  const output = parseModalities(model.architecture?.output_modalities);

  return {
    id: model.id,
    providerId: profileId,
    maxInputTokens: model.context_length,
    maxOutputTokensLimit: model.max_output_tokens,
    inputCostPerToken: parsePrice(model.pricing_per_token?.prompt),
    outputCostPerToken: parsePrice(model.pricing_per_token?.completion),
    cacheWriteInputTokenCost: parsePrice(model.pricing_per_token?.input_cache_write),
    cacheReadInputTokenCost: parsePrice(model.pricing_per_token?.input_cache_read),
    modalities: input.length > 0 || output.length > 0 ? { input, output } : undefined,
  } satisfies Model;
};

const loadImpactRelayModels = async (profile: ProviderProfile, settings: SettingsData): Promise<LoadModelsResponse> => {
  if (!isImpactRelayProvider(profile.provider)) {
    return { models: [], success: false };
  }

  const provider = profile.provider as ImpactRelayProvider;
  const apiKey = provider.apiKey || '';

  const apiKeyEnv = getEffectiveEnvironmentVariable('IMPACT_RELAY_API_KEY', settings);

  const effectiveApiKey = apiKey || apiKeyEnv?.value;

  if (!effectiveApiKey) {
    return { models: [], success: false };
  }

  try {
    const response = await fetch(`${IMPACT_RELAY_BASE_URL}/models`, {
      headers: { Authorization: `Bearer ${effectiveApiKey}` },
    });
    if (!response.ok) {
      const errorMsg = `Impact Relay models API response failed: ${response.status} ${response.statusText} ${await response.text()}`;
      logger.debug(errorMsg);
      return { models: [], success: false, error: errorMsg };
    }

    const data = (await response.json()) as ImpactRelayModelsResponse;
    const models = data.data?.map((model) => toModel(model, profile.id)) || [];

    logger.info(`Loaded ${models.length} Impact Relay models for profile ${profile.id}`);
    return { models, success: true };
  } catch (error) {
    const errorMsg = typeof error === 'string' ? error : error instanceof Error ? error.message : 'Unknown error loading Impact Relay models';
    logger.warn('Failed to fetch Impact Relay models via API:', error);
    return { models: [], success: false, error: errorMsg };
  }
};

const hasImpactRelayEnvVars = (settings: SettingsData): boolean => {
  return !!getEffectiveEnvironmentVariable('IMPACT_RELAY_API_KEY', settings)?.value;
};

const getImpactRelayAiderMapping = (provider: ProviderProfile, modelId: string, settings: SettingsData, projectDir: string): AiderModelMapping => {
  const impactRelayProvider = provider.provider as ImpactRelayProvider;
  const envVars: Record<string, string> = {};

  if (impactRelayProvider.apiKey) {
    envVars.OPENAI_API_KEY = impactRelayProvider.apiKey;
  } else {
    const effectiveVar = getEffectiveEnvironmentVariable('IMPACT_RELAY_API_KEY', settings, projectDir);
    if (effectiveVar) {
      envVars.OPENAI_API_KEY = effectiveVar.value;
    }
  }

  envVars.OPENAI_API_BASE = IMPACT_RELAY_BASE_URL;

  return {
    modelName: `openai/${modelId}`,
    environmentVariables: envVars,
  };
};

const createImpactRelayLlm = (profile: ProviderProfile, model: Model, settings: SettingsData, projectDir: string): LanguageModel => {
  const provider = profile.provider as ImpactRelayProvider;
  let apiKey = provider.apiKey;

  if (!apiKey) {
    const effectiveVar = getEffectiveEnvironmentVariable('IMPACT_RELAY_API_KEY', settings, projectDir);
    if (effectiveVar) {
      apiKey = effectiveVar.value;
      logger.debug(`Loaded IMPACT_RELAY_API_KEY from ${effectiveVar.source}`);
    }
  }

  if (!apiKey) {
    throw new Error(`API key is required for ${provider.name}. Check Providers settings or Aider environment variables (IMPACT_RELAY_API_KEY).`);
  }

  const compatibleProvider = createOpenAICompatible({
    name: provider.name,
    apiKey,
    baseURL: IMPACT_RELAY_BASE_URL,
    headers: {
      ...profile.headers,
      'HTTP-Referer': AIDER_DESK_WEBSITE,
      'X-Title': AIDER_DESK_TITLE,
    },
  });
  return compatibleProvider(model.id);
};

export const impactRelayProviderStrategy: LlmProviderStrategy = {
  createLlm: createImpactRelayLlm,
  getUsageReport: getDefaultUsageReport,

  loadModels: loadImpactRelayModels,
  hasEnvVars: hasImpactRelayEnvVars,
  getAiderMapping: getImpactRelayAiderMapping,
  getModelInfo: getDefaultModelInfo,
};
