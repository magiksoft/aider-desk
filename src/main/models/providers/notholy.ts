import { Model, ModelModality, ProviderProfile, SettingsData } from '@common/types';
import { isNotHolyProvider, NotHolyProvider } from '@common/agent';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';

import { getDefaultModelInfo, getDefaultUsageReport } from './default';

import type { LanguageModel } from 'ai';

import { AIDER_DESK_TITLE, AIDER_DESK_WEBSITE } from '@/constants';
import { AiderModelMapping, LlmProviderStrategy, LoadModelsResponse } from '@/models';
import logger from '@/logger';
import { getEffectiveEnvironmentVariable } from '@/utils';

const NOTHOLY_BASE_URL = 'https://api.notholy.com/v1';

interface NotHolyPricing {
  input?: string;
  output?: string;
  cached_input?: string;
}

interface NotHolyModel {
  id: string;
  status?: string;
  context_length?: number;
  max_output_tokens?: number;
  input_modalities?: string[];
  pricing?: NotHolyPricing;
}

interface NotHolyModelsResponse {
  data?: NotHolyModel[];
}

// Prices are USD per million tokens, sent as decimal strings; convert them to dollars per token
const parsePrice = (perMillionTokens: string | undefined): number | undefined => {
  const value = Number(perMillionTokens);
  if (perMillionTokens === undefined || !Number.isFinite(value) || value <= 0) {
    return undefined;
  }
  return value / 1e6;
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

const toModel = (model: NotHolyModel, profileId: string): Model => {
  const input = parseModalities(model.input_modalities);

  return {
    id: model.id,
    providerId: profileId,
    maxInputTokens: model.context_length,
    maxOutputTokensLimit: model.max_output_tokens,
    inputCostPerToken: parsePrice(model.pricing?.input),
    outputCostPerToken: parsePrice(model.pricing?.output),
    cacheReadInputTokenCost: parsePrice(model.pricing?.cached_input),
    modalities: input.length > 0 ? { input, output: [ModelModality.Text] } : undefined,
  } satisfies Model;
};

const loadNotHolyModels = async (profile: ProviderProfile, settings: SettingsData): Promise<LoadModelsResponse> => {
  if (!isNotHolyProvider(profile.provider)) {
    return { models: [], success: false };
  }

  const provider = profile.provider as NotHolyProvider;
  const apiKey = provider.apiKey || '';

  const apiKeyEnv = getEffectiveEnvironmentVariable('NOTHOLY_API_KEY', settings);

  const effectiveApiKey = apiKey || apiKeyEnv?.value;

  if (!effectiveApiKey) {
    return { models: [], success: false };
  }

  try {
    const response = await fetch(`${NOTHOLY_BASE_URL}/models`, {
      headers: { Authorization: `Bearer ${effectiveApiKey}` },
    });
    if (!response.ok) {
      const errorMsg = `NotHoly models API response failed: ${response.status} ${response.statusText} ${await response.text()}`;
      logger.debug(errorMsg);
      return { models: [], success: false, error: errorMsg };
    }

    const data = (await response.json()) as NotHolyModelsResponse;
    const models = data.data?.filter((model) => model.status !== 'deprecated').map((model) => toModel(model, profile.id)) || [];

    logger.info(`Loaded ${models.length} NotHoly models for profile ${profile.id}`);
    return { models, success: true };
  } catch (error) {
    const errorMsg = typeof error === 'string' ? error : error instanceof Error ? error.message : 'Unknown error loading NotHoly models';
    logger.warn('Failed to fetch NotHoly models via API:', error);
    return { models: [], success: false, error: errorMsg };
  }
};

const hasNotHolyEnvVars = (settings: SettingsData): boolean => {
  return !!getEffectiveEnvironmentVariable('NOTHOLY_API_KEY', settings)?.value;
};

const getNotHolyAiderMapping = (provider: ProviderProfile, modelId: string, settings: SettingsData, projectDir: string): AiderModelMapping => {
  const notholyProvider = provider.provider as NotHolyProvider;
  const envVars: Record<string, string> = {};

  if (notholyProvider.apiKey) {
    envVars.OPENAI_API_KEY = notholyProvider.apiKey;
  } else {
    const effectiveVar = getEffectiveEnvironmentVariable('NOTHOLY_API_KEY', settings, projectDir);
    if (effectiveVar) {
      envVars.OPENAI_API_KEY = effectiveVar.value;
    }
  }

  envVars.OPENAI_API_BASE = NOTHOLY_BASE_URL;

  return {
    modelName: `openai/${modelId}`,
    environmentVariables: envVars,
  };
};

const createNotHolyLlm = (profile: ProviderProfile, model: Model, settings: SettingsData, projectDir: string): LanguageModel => {
  const provider = profile.provider as NotHolyProvider;
  let apiKey = provider.apiKey;

  if (!apiKey) {
    const effectiveVar = getEffectiveEnvironmentVariable('NOTHOLY_API_KEY', settings, projectDir);
    if (effectiveVar) {
      apiKey = effectiveVar.value;
      logger.debug(`Loaded NOTHOLY_API_KEY from ${effectiveVar.source}`);
    }
  }

  if (!apiKey) {
    throw new Error(`API key is required for ${provider.name}. Check Providers settings or Aider environment variables (NOTHOLY_API_KEY).`);
  }

  const compatibleProvider = createOpenAICompatible({
    name: provider.name,
    apiKey,
    baseURL: NOTHOLY_BASE_URL,
    headers: {
      ...profile.headers,
      'HTTP-Referer': AIDER_DESK_WEBSITE,
      'X-Title': AIDER_DESK_TITLE,
    },
  });
  return compatibleProvider(model.id);
};

export const notholyProviderStrategy: LlmProviderStrategy = {
  createLlm: createNotHolyLlm,
  getUsageReport: getDefaultUsageReport,

  loadModels: loadNotHolyModels,
  hasEnvVars: hasNotHolyEnvVars,
  getAiderMapping: getNotHolyAiderMapping,
  getModelInfo: getDefaultModelInfo,
};
