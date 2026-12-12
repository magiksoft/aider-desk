import { Model, ProviderProfile, SettingsData } from '@common/types';
import { isAtlaraProvider, AtlaraProvider } from '@common/agent';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';

import { getDefaultModelInfo, getDefaultUsageReport } from './default';

import type { LanguageModel } from 'ai';

import { AIDER_DESK_TITLE, AIDER_DESK_WEBSITE } from '@/constants';
import { AiderModelMapping, LlmProviderStrategy, LoadModelsResponse } from '@/models';
import logger from '@/logger';
import { getEffectiveEnvironmentVariable } from '@/utils';

const ATLARA_BASE_URL = 'https://api.atlara.ai/v1';

interface AtlaraModel {
  id: string;
}

interface AtlaraModelsResponse {
  data?: AtlaraModel[];
}

const toModel = (model: AtlaraModel, profileId: string): Model => {
  return {
    id: model.id,
    providerId: profileId,
  } satisfies Model;
};

const loadAtlaraModels = async (profile: ProviderProfile, settings: SettingsData): Promise<LoadModelsResponse> => {
  if (!isAtlaraProvider(profile.provider)) {
    return { models: [], success: false };
  }

  const provider = profile.provider as AtlaraProvider;
  const apiKey = provider.apiKey || '';

  const apiKeyEnv = getEffectiveEnvironmentVariable('ATLARA_API_KEY', settings);

  const effectiveApiKey = apiKey || apiKeyEnv?.value;

  if (!effectiveApiKey) {
    return { models: [], success: false };
  }

  try {
    const response = await fetch(`${ATLARA_BASE_URL}/models`, {
      headers: { Authorization: `Bearer ${effectiveApiKey}` },
    });
    if (!response.ok) {
      const errorMsg = `Atlara models API response failed: ${response.status} ${response.statusText} ${await response.text()}`;
      logger.debug(errorMsg);
      return { models: [], success: false, error: errorMsg };
    }

    const data = (await response.json()) as AtlaraModelsResponse;
    const models = data.data?.map((model) => toModel(model, profile.id)) || [];

    logger.info(`Loaded ${models.length} Atlara models for profile ${profile.id}`);
    return { models, success: true };
  } catch (error) {
    const errorMsg = typeof error === 'string' ? error : error instanceof Error ? error.message : 'Unknown error loading Atlara models';
    logger.warn('Failed to fetch Atlara models via API:', error);
    return { models: [], success: false, error: errorMsg };
  }
};

const hasAtlaraEnvVars = (settings: SettingsData): boolean => {
  return !!getEffectiveEnvironmentVariable('ATLARA_API_KEY', settings)?.value;
};

const getAtlaraAiderMapping = (provider: ProviderProfile, modelId: string, settings: SettingsData, projectDir: string): AiderModelMapping => {
  const atlaraProvider = provider.provider as AtlaraProvider;
  const envVars: Record<string, string> = {};

  if (atlaraProvider.apiKey) {
    envVars.OPENAI_API_KEY = atlaraProvider.apiKey;
  } else {
    const effectiveVar = getEffectiveEnvironmentVariable('ATLARA_API_KEY', settings, projectDir);
    if (effectiveVar) {
      envVars.OPENAI_API_KEY = effectiveVar.value;
    }
  }

  envVars.OPENAI_API_BASE = ATLARA_BASE_URL;

  return {
    modelName: `openai/${modelId}`,
    environmentVariables: envVars,
  };
};

const createAtlaraLlm = (profile: ProviderProfile, model: Model, settings: SettingsData, projectDir: string): LanguageModel => {
  const provider = profile.provider as AtlaraProvider;
  let apiKey = provider.apiKey;

  if (!apiKey) {
    const effectiveVar = getEffectiveEnvironmentVariable('ATLARA_API_KEY', settings, projectDir);
    if (effectiveVar) {
      apiKey = effectiveVar.value;
      logger.debug(`Loaded ATLARA_API_KEY from ${effectiveVar.source}`);
    }
  }

  if (!apiKey) {
    throw new Error(`API key is required for ${provider.name}. Check Providers settings or Aider environment variables (ATLARA_API_KEY).`);
  }

  const compatibleProvider = createOpenAICompatible({
    name: provider.name,
    apiKey,
    baseURL: ATLARA_BASE_URL,
    headers: {
      ...profile.headers,
      'HTTP-Referer': AIDER_DESK_WEBSITE,
      'X-Title': AIDER_DESK_TITLE,
    },
  });
  return compatibleProvider(model.id);
};

export const atlaraProviderStrategy: LlmProviderStrategy = {
  createLlm: createAtlaraLlm,
  getUsageReport: getDefaultUsageReport,

  loadModels: loadAtlaraModels,
  hasEnvVars: hasAtlaraEnvVars,
  getAiderMapping: getAtlaraAiderMapping,
  getModelInfo: getDefaultModelInfo,
};
