import { Model, ModelModality, ProviderProfile, SettingsData } from '@common/types';
import { isHopscotchProvider, HopscotchProvider } from '@common/agent';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';

import { getDefaultModelInfo, getDefaultUsageReport } from './default';

import type { LanguageModel } from 'ai';

import { AIDER_DESK_TITLE, AIDER_DESK_WEBSITE } from '@/constants';
import { AiderModelMapping, LlmProviderStrategy, LoadModelsResponse } from '@/models';
import logger from '@/logger';
import { getEffectiveEnvironmentVariable } from '@/utils';

const HOPSCOTCH_BASE_URL = 'https://api.hopscotchlabs.ai/v1';

interface HopscotchModelInfo {
  context_window_tokens?: number;
  max_output_tokens?: number;
  modalities_in?: string[];
  endpoint_families?: string[];
}

interface HopscotchModel {
  id: string;
  uniblock?: HopscotchModelInfo;
}

interface HopscotchModelsResponse {
  data?: HopscotchModel[];
}

const MODALITY_MAP: Record<string, ModelModality> = {
  text: ModelModality.Text,
  image: ModelModality.Image,
  audio: ModelModality.Audio,
  video: ModelModality.Video,
  pdf: ModelModality.Pdf,
};

const parseModalities = (values: string[] | undefined): ModelModality[] =>
  (values ?? []).map((value) => MODALITY_MAP[value]).filter((value): value is ModelModality => value !== undefined);

// The list also has embedding, image, video and speech models; keep the ones that serve Chat Completions
const isChatModel = (model: HopscotchModel): boolean => {
  const families = model.uniblock?.endpoint_families;
  return !families || families.includes('chat_completions');
};

const toModel = (model: HopscotchModel, profileId: string): Model => {
  const info = model.uniblock;
  const input = parseModalities(info?.modalities_in);

  return {
    id: model.id,
    providerId: profileId,
    maxInputTokens: info?.context_window_tokens,
    maxOutputTokensLimit: info?.max_output_tokens,
    modalities: input.length > 0 ? { input, output: [ModelModality.Text] } : undefined,
  } satisfies Model;
};

const loadHopscotchModels = async (profile: ProviderProfile, settings: SettingsData): Promise<LoadModelsResponse> => {
  if (!isHopscotchProvider(profile.provider)) {
    return { models: [], success: false };
  }

  const provider = profile.provider as HopscotchProvider;
  const apiKey = provider.apiKey || '';

  const apiKeyEnv = getEffectiveEnvironmentVariable('HOPSCOTCH_API_KEY', settings);

  const effectiveApiKey = apiKey || apiKeyEnv?.value;

  if (!effectiveApiKey) {
    return { models: [], success: false };
  }

  try {
    const response = await fetch(`${HOPSCOTCH_BASE_URL}/models`, {
      headers: { Authorization: `Bearer ${effectiveApiKey}` },
    });
    if (!response.ok) {
      const errorMsg = `Hopscotch models API response failed: ${response.status} ${response.statusText} ${await response.text()}`;
      logger.debug(errorMsg);
      return { models: [], success: false, error: errorMsg };
    }

    const data = (await response.json()) as HopscotchModelsResponse;
    const models = data.data?.filter(isChatModel).map((model) => toModel(model, profile.id)) || [];

    logger.info(`Loaded ${models.length} Hopscotch models for profile ${profile.id}`);
    return { models, success: true };
  } catch (error) {
    const errorMsg = typeof error === 'string' ? error : error instanceof Error ? error.message : 'Unknown error loading Hopscotch models';
    logger.warn('Failed to fetch Hopscotch models via API:', error);
    return { models: [], success: false, error: errorMsg };
  }
};

const hasHopscotchEnvVars = (settings: SettingsData): boolean => {
  return !!getEffectiveEnvironmentVariable('HOPSCOTCH_API_KEY', settings)?.value;
};

const getHopscotchAiderMapping = (provider: ProviderProfile, modelId: string, settings: SettingsData, projectDir: string): AiderModelMapping => {
  const hopscotchProvider = provider.provider as HopscotchProvider;
  const envVars: Record<string, string> = {};

  if (hopscotchProvider.apiKey) {
    envVars.OPENAI_API_KEY = hopscotchProvider.apiKey;
  } else {
    const effectiveVar = getEffectiveEnvironmentVariable('HOPSCOTCH_API_KEY', settings, projectDir);
    if (effectiveVar) {
      envVars.OPENAI_API_KEY = effectiveVar.value;
    }
  }

  envVars.OPENAI_API_BASE = HOPSCOTCH_BASE_URL;

  return {
    modelName: `openai/${modelId}`,
    environmentVariables: envVars,
  };
};

const createHopscotchLlm = (profile: ProviderProfile, model: Model, settings: SettingsData, projectDir: string): LanguageModel => {
  const provider = profile.provider as HopscotchProvider;
  let apiKey = provider.apiKey;

  if (!apiKey) {
    const effectiveVar = getEffectiveEnvironmentVariable('HOPSCOTCH_API_KEY', settings, projectDir);
    if (effectiveVar) {
      apiKey = effectiveVar.value;
      logger.debug(`Loaded HOPSCOTCH_API_KEY from ${effectiveVar.source}`);
    }
  }

  if (!apiKey) {
    throw new Error(`API key is required for ${provider.name}. Check Providers settings or Aider environment variables (HOPSCOTCH_API_KEY).`);
  }

  const compatibleProvider = createOpenAICompatible({
    name: provider.name,
    apiKey,
    baseURL: HOPSCOTCH_BASE_URL,
    headers: {
      ...profile.headers,
      'HTTP-Referer': AIDER_DESK_WEBSITE,
      'X-Title': AIDER_DESK_TITLE,
    },
  });
  return compatibleProvider(model.id);
};

export const hopscotchProviderStrategy: LlmProviderStrategy = {
  createLlm: createHopscotchLlm,
  getUsageReport: getDefaultUsageReport,

  loadModels: loadHopscotchModels,
  hasEnvVars: hasHopscotchEnvVars,
  getAiderMapping: getHopscotchAiderMapping,
  getModelInfo: getDefaultModelInfo,
};
