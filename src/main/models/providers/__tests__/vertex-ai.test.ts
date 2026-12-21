import { ProviderProfile, SettingsData } from '@common/types';
import { expect, it, vi } from 'vitest';

import { createVertexAiLlm, loadVertexAIModels } from '../vertex-ai';

const { loadCatalog, createVertex } = vi.hoisted(() => ({ loadCatalog: vi.fn(), createVertex: vi.fn() }));
vi.mock('@/logger');
vi.mock('@/utils', () => ({ getEffectiveEnvironmentVariable: vi.fn() }));
vi.mock('@ai-sdk/google-vertex', () => ({ createVertex }));
vi.mock('google-auth-library', () => ({ GoogleAuth: class {} }));
vi.mock('@google-cloud/aiplatform', () => {
  loadCatalog();
  return {
    v1beta1: {
      ModelGardenServiceClient: class {
        listPublisherModels = vi.fn().mockResolvedValue([[{ name: 'publishers/google/models/test' }]]);
      },
    },
  };
});

it('loads the Vertex catalog SDK only for configured model discovery, not inference', async () => {
  const settings = {} as SettingsData;
  const provider = { name: 'vertex-ai', project: '', location: 'global', includeThoughts: false, thinkingBudget: 0 } as const;
  const profile: ProviderProfile = { id: 'vertex', provider };
  expect(await loadVertexAIModels(profile, settings)).toEqual({ models: [], success: false });
  const configured = { ...profile, provider: { ...provider, project: 'project' } };
  const model = { providerId: profile.id, id: 'test' };
  createVertex.mockReturnValue(() => model);
  expect(await createVertexAiLlm(configured, model, settings, '/project')).toBe(model);
  expect(loadCatalog).not.toHaveBeenCalled();
  expect(await loadVertexAIModels(configured, settings)).toEqual({ models: [{ ...model, temperature: 0.7 }], success: true });
  expect(loadCatalog).toHaveBeenCalledTimes(1);
});
