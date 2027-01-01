import { Model, ProviderProfile, SettingsData } from '@common/types';
import { isSidehopProvider, SidehopProvider } from '@common/agent';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';

import { getDefaultModelInfo, getDefaultUsageReport } from './default';

import type { LanguageModel } from 'ai';

import { AIDER_DESK_TITLE, AIDER_DESK_WEBSITE } from '@/constants';
import { AiderModelMapping, LlmProviderStrategy, LoadModelsResponse } from '@/models';
import logger from '@/logger';
import { getEffectiveEnvironmentVariable } from '@/utils';

const SIDEHOP_BASE_URL = 'https://api.sidehop.com/v1';

interface SidehopPricing {
  input?: number;
  output?: number;
}

interface SidehopModel {
  id: string;
  context_length?: number;
  endpoint?: string;
  pricing?: SidehopPricing;
}

interface SidehopModelsResponse {
  data?: SidehopModel[];
}

// Prices are in dollars per million tokens; convert them to dollars per token
const parsePrice = (pricePerMillionTokens: number | undefined): number | undefined => {
  if (typeof pricePerMillionTokens !== 'number' || !Number.isFinite(pricePerMillionTokens) || pricePerMillionTokens <= 0) {
    return undefined;
  }
  return pricePerMillionTokens / 1_000_000;
};

const isChatModel = (model: SidehopModel): boolean => !model.endpoint || model.endpoint.endsWith('/chat/completions');

const toModel = (model: SidehopModel, profileId: string): Model => {
  return {
    id: model.id,
    providerId: profileId,
    maxInputTokens: model.context_length,
    inputCostPerToken: parsePrice(model.pricing?.input),
    outputCostPerToken: parsePrice(model.pricing?.output),
  } satisfies Model;
};

const loadSidehopModels = async (profile: ProviderProfile, settings: SettingsData): Promise<LoadModelsResponse> => {
  if (!isSidehopProvider(profile.provider)) {
    return { models: [], success: false };
  }

  const provider = profile.provider as SidehopProvider;
  const apiKey = provider.apiKey || '';

  const apiKeyEnv = getEffectiveEnvironmentVariable('SIDEHOP_API_KEY', settings);

  const effectiveApiKey = apiKey || apiKeyEnv?.value;

  if (!effectiveApiKey) {
    return { models: [], success: false };
  }

  try {
    const response = await fetch(`${SIDEHOP_BASE_URL}/models`, {
      headers: { Authorization: `Bearer ${effectiveApiKey}` },
    });
    if (!response.ok) {
      const errorMsg = `Sidehop models API response failed: ${response.status} ${response.statusText} ${await response.text()}`;
      logger.debug(errorMsg);
      return { models: [], success: false, error: errorMsg };
    }

    const data = (await response.json()) as SidehopModelsResponse;
    const models = data.data?.filter(isChatModel).map((model) => toModel(model, profile.id)) || [];

    logger.info(`Loaded ${models.length} Sidehop models for profile ${profile.id}`);
    return { models, success: true };
  } catch (error) {
    const errorMsg = typeof error === 'string' ? error : error instanceof Error ? error.message : 'Unknown error loading Sidehop models';
    logger.warn('Failed to fetch Sidehop models via API:', error);
    return { models: [], success: false, error: errorMsg };
  }
};

const hasSidehopEnvVars = (settings: SettingsData): boolean => {
  return !!getEffectiveEnvironmentVariable('SIDEHOP_API_KEY', settings)?.value;
};

const getSidehopAiderMapping = (provider: ProviderProfile, modelId: string, settings: SettingsData, projectDir: string): AiderModelMapping => {
  const sidehopProvider = provider.provider as SidehopProvider;
  const envVars: Record<string, string> = {};

  if (sidehopProvider.apiKey) {
    envVars.OPENAI_API_KEY = sidehopProvider.apiKey;
  } else {
    const effectiveVar = getEffectiveEnvironmentVariable('SIDEHOP_API_KEY', settings, projectDir);
    if (effectiveVar) {
      envVars.OPENAI_API_KEY = effectiveVar.value;
    }
  }

  envVars.OPENAI_API_BASE = SIDEHOP_BASE_URL;

  return {
    modelName: `openai/${modelId}`,
    environmentVariables: envVars,
  };
};

const createSidehopLlm = (profile: ProviderProfile, model: Model, settings: SettingsData, projectDir: string): LanguageModel => {
  const provider = profile.provider as SidehopProvider;
  let apiKey = provider.apiKey;

  if (!apiKey) {
    const effectiveVar = getEffectiveEnvironmentVariable('SIDEHOP_API_KEY', settings, projectDir);
    if (effectiveVar) {
      apiKey = effectiveVar.value;
      logger.debug(`Loaded SIDEHOP_API_KEY from ${effectiveVar.source}`);
    }
  }

  if (!apiKey) {
    throw new Error(`API key is required for ${provider.name}. Check Providers settings or Aider environment variables (SIDEHOP_API_KEY).`);
  }

  const compatibleProvider = createOpenAICompatible({
    name: provider.name,
    apiKey,
    baseURL: SIDEHOP_BASE_URL,
    headers: {
      ...profile.headers,
      'HTTP-Referer': AIDER_DESK_WEBSITE,
      'X-Title': AIDER_DESK_TITLE,
    },
  });
  return compatibleProvider(model.id);
};

export const sidehopProviderStrategy: LlmProviderStrategy = {
  createLlm: createSidehopLlm,
  getUsageReport: getDefaultUsageReport,

  loadModels: loadSidehopModels,
  hasEnvVars: hasSidehopEnvVars,
  getAiderMapping: getSidehopAiderMapping,
  getModelInfo: getDefaultModelInfo,
};
