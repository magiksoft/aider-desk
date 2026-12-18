import { Model, ProviderProfile, SettingsData } from '@common/types';
import { isWorldRouterProvider, WorldRouterProvider } from '@common/agent';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';

import { getDefaultModelInfo, getDefaultUsageReport } from './default';

import type { LanguageModel } from 'ai';

import { AIDER_DESK_TITLE, AIDER_DESK_WEBSITE } from '@/constants';
import { AiderModelMapping, LlmProviderStrategy, LoadModelsResponse } from '@/models';
import logger from '@/logger';
import { getEffectiveEnvironmentVariable } from '@/utils';

const WORLDROUTER_BASE_URL = 'https://inference-api.worldrouter.ai/v1';

interface WorldRouterModel {
  id: string;
}

interface WorldRouterModelsResponse {
  data?: WorldRouterModel[];
}

// WorldRouter's /v1/models returns OpenAI-style entries (id, object, created, owned_by) with no
// context window or pricing, so those fields are left to the defaults.
const toModel = (model: WorldRouterModel, profileId: string): Model =>
  ({
    id: model.id,
    providerId: profileId,
  }) satisfies Model;

const loadWorldRouterModels = async (profile: ProviderProfile, settings: SettingsData): Promise<LoadModelsResponse> => {
  if (!isWorldRouterProvider(profile.provider)) {
    return { models: [], success: false };
  }

  const provider = profile.provider as WorldRouterProvider;
  const apiKey = provider.apiKey || '';

  const apiKeyEnv = getEffectiveEnvironmentVariable('WORLDROUTER_API_KEY', settings);

  const effectiveApiKey = apiKey || apiKeyEnv?.value;

  if (!effectiveApiKey) {
    return { models: [], success: false };
  }

  try {
    const response = await fetch(`${WORLDROUTER_BASE_URL}/models`, {
      headers: { Authorization: `Bearer ${effectiveApiKey}` },
    });
    if (!response.ok) {
      const errorMsg = `WorldRouter models API response failed: ${response.status} ${response.statusText} ${await response.text()}`;
      logger.debug(errorMsg);
      return { models: [], success: false, error: errorMsg };
    }

    const data = (await response.json()) as WorldRouterModelsResponse;
    const models = data.data?.map((model) => toModel(model, profile.id)) || [];

    logger.info(`Loaded ${models.length} WorldRouter models for profile ${profile.id}`);
    return { models, success: true };
  } catch (error) {
    const errorMsg = typeof error === 'string' ? error : error instanceof Error ? error.message : 'Unknown error loading WorldRouter models';
    logger.warn('Failed to fetch WorldRouter models via API:', error);
    return { models: [], success: false, error: errorMsg };
  }
};

const hasWorldRouterEnvVars = (settings: SettingsData): boolean => {
  return !!getEffectiveEnvironmentVariable('WORLDROUTER_API_KEY', settings)?.value;
};

const getWorldRouterAiderMapping = (provider: ProviderProfile, modelId: string, settings: SettingsData, projectDir: string): AiderModelMapping => {
  const worldRouterProvider = provider.provider as WorldRouterProvider;
  const envVars: Record<string, string> = {};

  if (worldRouterProvider.apiKey) {
    envVars.OPENAI_API_KEY = worldRouterProvider.apiKey;
  } else {
    const effectiveVar = getEffectiveEnvironmentVariable('WORLDROUTER_API_KEY', settings, projectDir);
    if (effectiveVar) {
      envVars.OPENAI_API_KEY = effectiveVar.value;
    }
  }

  envVars.OPENAI_API_BASE = WORLDROUTER_BASE_URL;

  return {
    modelName: `openai/${modelId}`,
    environmentVariables: envVars,
  };
};

const createWorldRouterLlm = (profile: ProviderProfile, model: Model, settings: SettingsData, projectDir: string): LanguageModel => {
  const provider = profile.provider as WorldRouterProvider;
  let apiKey = provider.apiKey;

  if (!apiKey) {
    const effectiveVar = getEffectiveEnvironmentVariable('WORLDROUTER_API_KEY', settings, projectDir);
    if (effectiveVar) {
      apiKey = effectiveVar.value;
      logger.debug(`Loaded WORLDROUTER_API_KEY from ${effectiveVar.source}`);
    }
  }

  if (!apiKey) {
    throw new Error(`API key is required for ${provider.name}. Check Providers settings or Aider environment variables (WORLDROUTER_API_KEY).`);
  }

  const compatibleProvider = createOpenAICompatible({
    name: provider.name,
    apiKey,
    baseURL: WORLDROUTER_BASE_URL,
    headers: {
      ...profile.headers,
      'HTTP-Referer': AIDER_DESK_WEBSITE,
      'X-Title': AIDER_DESK_TITLE,
    },
  });
  return compatibleProvider(model.id);
};

export const worldRouterProviderStrategy: LlmProviderStrategy = {
  createLlm: createWorldRouterLlm,
  getUsageReport: getDefaultUsageReport,

  loadModels: loadWorldRouterModels,
  hasEnvVars: hasWorldRouterEnvVars,
  getAiderMapping: getWorldRouterAiderMapping,
  getModelInfo: getDefaultModelInfo,
};
