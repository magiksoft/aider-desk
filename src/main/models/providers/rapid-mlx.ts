import { Model, ModelModality, ProviderProfile, SettingsData } from '@common/types';
import { isRapidMlxProvider, RapidMlxProvider } from '@common/agent';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';

import type { LanguageModel } from 'ai';

import { AiderModelMapping, LlmProviderStrategy, LoadModelsResponse } from '@/models';
import logger from '@/logger';
import { getEffectiveEnvironmentVariable } from '@/utils';
import { getDefaultUsageReport } from '@/models/providers/default';

const RAPID_MLX_DEFAULT_BASE_URL = 'http://localhost:8000/v1';
const RAPID_MLX_API_BASE = 'RAPID_MLX_API_BASE';

interface RapidMlxModelCard {
  id: string;
  context_window?: number | null;
  max_model_len?: number | null;
  capabilities?: unknown;
}

const getBaseUrl = (provider: RapidMlxProvider, settings: SettingsData, projectDir?: string): string => {
  const baseUrl =
    provider.baseUrl?.trim() || getEffectiveEnvironmentVariable(RAPID_MLX_API_BASE, settings, projectDir)?.value?.trim() || RAPID_MLX_DEFAULT_BASE_URL;
  return baseUrl.replace(/\/+$/g, '');
};

const isChatModel = (card: RapidMlxModelCard): boolean => !Array.isArray(card.capabilities) || card.capabilities.includes('text');

const toModel = (card: RapidMlxModelCard, providerId: string): Model => {
  const capabilities = Array.isArray(card.capabilities) ? card.capabilities : undefined;

  return {
    id: card.id,
    providerId,
    maxInputTokens: card.max_model_len ?? card.context_window ?? undefined,
    supportsTools: capabilities?.includes('tools'),
    modalities: capabilities
      ? {
          input: capabilities.includes('vision') ? [ModelModality.Text, ModelModality.Image] : [ModelModality.Text],
          output: [ModelModality.Text],
        }
      : undefined,
  };
};

export const loadRapidMlxModels = async (profile: ProviderProfile, settings: SettingsData): Promise<LoadModelsResponse> => {
  if (!isRapidMlxProvider(profile.provider)) {
    return { models: [], success: false };
  }

  const baseUrl = getBaseUrl(profile.provider, settings);

  try {
    const response = await fetch(`${baseUrl}/models`);
    if (!response.ok) {
      const errorMsg = `Rapid-MLX models API response failed: ${response.status} ${response.statusText} ${await response.text()}`;
      logger.warn(errorMsg);
      return { models: [], success: false, error: errorMsg };
    }

    const data = (await response.json()) as { data?: RapidMlxModelCard[] };
    const models = data?.data?.filter(isChatModel).map((card) => toModel(card, profile.id)) ?? [];

    logger.info(`Loaded ${models.length} Rapid-MLX models from ${baseUrl} for profile ${profile.id}`);
    return { models, success: true };
  } catch (error) {
    const errorMsg = typeof error === 'string' ? error : error instanceof Error ? error.message : 'Unknown error loading Rapid-MLX models';
    logger.error('Error loading Rapid-MLX models:', error);
    return { models: [], success: false, error: errorMsg };
  }
};

export const hasRapidMlxEnvVars = (settings: SettingsData): boolean => !!getEffectiveEnvironmentVariable(RAPID_MLX_API_BASE, settings)?.value?.trim();

export const getRapidMlxAiderMapping = (profile: ProviderProfile, modelId: string, settings: SettingsData, projectDir: string): AiderModelMapping => ({
  modelName: `openai/${modelId}`,
  environmentVariables: {
    OPENAI_API_BASE: getBaseUrl(profile.provider as RapidMlxProvider, settings, projectDir),
    OPENAI_API_KEY: 'rapid-mlx',
  },
});

export const createRapidMlxLlm = (profile: ProviderProfile, model: Model, settings: SettingsData, projectDir: string): LanguageModel => {
  const provider = createOpenAICompatible({
    name: 'rapid-mlx',
    baseURL: getBaseUrl(profile.provider as RapidMlxProvider, settings, projectDir),
    headers: profile.headers,
    includeUsage: true,
  });
  return provider(model.id);
};

export const rapidMlxProviderStrategy: LlmProviderStrategy = {
  createLlm: createRapidMlxLlm,
  getUsageReport: getDefaultUsageReport,
  loadModels: loadRapidMlxModels,
  hasEnvVars: hasRapidMlxEnvVars,
  getAiderMapping: getRapidMlxAiderMapping,
};
