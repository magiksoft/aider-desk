import { Model, ModelModality, ProviderProfile, SettingsData } from '@common/types';
import { AtmoRouterProvider, isAtmoRouterProvider } from '@common/agent';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';

import { getDefaultModelInfo, getDefaultUsageReport } from './default';

import type { LanguageModel } from 'ai';

import { AIDER_DESK_TITLE, AIDER_DESK_WEBSITE } from '@/constants';
import { AiderModelMapping, LlmProviderStrategy, LoadModelsResponse } from '@/models';
import logger from '@/logger';
import { getEffectiveEnvironmentVariable } from '@/utils';

const ATMOROUTER_BASE_URL = 'https://atmorouter.dev/v1';

interface AtmoRouterModel {
  id: string;
  context_length?: number;
  max_output_tokens?: number;
  modality?: string;
}

interface AtmoRouterModelsResponse {
  data?: AtmoRouterModel[];
}

const MODALITY_MAP: Record<string, ModelModality> = {
  text: ModelModality.Text,
  image: ModelModality.Image,
  audio: ModelModality.Audio,
  video: ModelModality.Video,
  pdf: ModelModality.Pdf,
};

// The API returns input modalities as a comma-separated string, e.g. "text,image"
const parseModalities = (value: string | undefined): ModelModality[] =>
  (value ?? '')
    .split(',')
    .map((part) => MODALITY_MAP[part.trim()])
    .filter((modality): modality is ModelModality => modality !== undefined);

const toModel = (model: AtmoRouterModel, profileId: string): Model => {
  const input = parseModalities(model.modality);

  return {
    id: model.id,
    providerId: profileId,
    maxInputTokens: model.context_length,
    maxOutputTokensLimit: model.max_output_tokens,
    // Per-token costs are left unset: AtmoRouter bills per price tier, so the listed "from" price is not always what a request costs
    modalities: input.length > 0 ? { input, output: [ModelModality.Text] } : undefined,
  } satisfies Model;
};

const loadAtmoRouterModels = async (profile: ProviderProfile, settings: SettingsData): Promise<LoadModelsResponse> => {
  if (!isAtmoRouterProvider(profile.provider)) {
    return { models: [], success: false };
  }

  const provider = profile.provider as AtmoRouterProvider;
  const apiKey = provider.apiKey || '';

  const apiKeyEnv = getEffectiveEnvironmentVariable('ATMOROUTER_API_KEY', settings);

  const effectiveApiKey = apiKey || apiKeyEnv?.value;

  if (!effectiveApiKey) {
    return { models: [], success: false };
  }

  try {
    const response = await fetch(`${ATMOROUTER_BASE_URL}/models`, {
      headers: { Authorization: `Bearer ${effectiveApiKey}` },
    });
    if (!response.ok) {
      const errorMsg = `AtmoRouter models API response failed: ${response.status} ${response.statusText} ${await response.text()}`;
      logger.debug(errorMsg);
      return { models: [], success: false, error: errorMsg };
    }

    const data = (await response.json()) as AtmoRouterModelsResponse;
    const models = data.data?.map((model) => toModel(model, profile.id)) || [];

    logger.info(`Loaded ${models.length} AtmoRouter models for profile ${profile.id}`);
    return { models, success: true };
  } catch (error) {
    const errorMsg = typeof error === 'string' ? error : error instanceof Error ? error.message : 'Unknown error loading AtmoRouter models';
    logger.warn('Failed to fetch AtmoRouter models via API:', error);
    return { models: [], success: false, error: errorMsg };
  }
};

const hasAtmoRouterEnvVars = (settings: SettingsData): boolean => {
  return !!getEffectiveEnvironmentVariable('ATMOROUTER_API_KEY', settings)?.value;
};

const getAtmoRouterAiderMapping = (provider: ProviderProfile, modelId: string, settings: SettingsData, projectDir: string): AiderModelMapping => {
  const atmoRouterProvider = provider.provider as AtmoRouterProvider;
  const envVars: Record<string, string> = {};

  if (atmoRouterProvider.apiKey) {
    envVars.OPENAI_API_KEY = atmoRouterProvider.apiKey;
  } else {
    const effectiveVar = getEffectiveEnvironmentVariable('ATMOROUTER_API_KEY', settings, projectDir);
    if (effectiveVar) {
      envVars.OPENAI_API_KEY = effectiveVar.value;
    }
  }

  envVars.OPENAI_API_BASE = ATMOROUTER_BASE_URL;

  return {
    modelName: `openai/${modelId}`,
    environmentVariables: envVars,
  };
};

const createAtmoRouterLlm = (profile: ProviderProfile, model: Model, settings: SettingsData, projectDir: string): LanguageModel => {
  const provider = profile.provider as AtmoRouterProvider;
  let apiKey = provider.apiKey;

  if (!apiKey) {
    const effectiveVar = getEffectiveEnvironmentVariable('ATMOROUTER_API_KEY', settings, projectDir);
    if (effectiveVar) {
      apiKey = effectiveVar.value;
      logger.debug(`Loaded ATMOROUTER_API_KEY from ${effectiveVar.source}`);
    }
  }

  if (!apiKey) {
    throw new Error(`API key is required for ${provider.name}. Check Providers settings or Aider environment variables (ATMOROUTER_API_KEY).`);
  }

  const compatibleProvider = createOpenAICompatible({
    name: provider.name,
    apiKey,
    baseURL: ATMOROUTER_BASE_URL,
    headers: {
      ...profile.headers,
      'HTTP-Referer': AIDER_DESK_WEBSITE,
      'X-Title': AIDER_DESK_TITLE,
    },
  });
  return compatibleProvider(model.id);
};

export const atmoRouterProviderStrategy: LlmProviderStrategy = {
  createLlm: createAtmoRouterLlm,
  getUsageReport: getDefaultUsageReport,

  loadModels: loadAtmoRouterModels,
  hasEnvVars: hasAtmoRouterEnvVars,
  getAiderMapping: getAtmoRouterAiderMapping,
  getModelInfo: getDefaultModelInfo,
};
