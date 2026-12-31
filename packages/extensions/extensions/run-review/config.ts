import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';

import { z } from 'zod';
import type { ProjectContext } from '@aiderdesk/extensions';

export const DEFAULT_AGENT_PROFILE_ID = 'reviewer';
export const DEFAULT_REVIEW_PROMPT =
  'Review the changes in this checkout against the task request. Look for correctness issues, regressions, edge cases, and missing tests. Do not edit files.\n\nReport findings in severity order. Begin every finding line with its severity in brackets: [Critical], [High], [Medium], or [Low], followed by the issue description with file and line references. Write exactly "No issues found." when there is nothing to report.';

const baseActionSchema = z.object({
  agentProfileId: z.string().trim().default(''),
  modelId: z.string().trim().default(''),
  prompt: z.string().trim().min(1).max(4000),
});

const customActionSchema = baseActionSchema.extend({
  label: z.string().trim().min(1).max(64),
});

const defaultActionSchema = baseActionSchema.extend({
  agentProfileId: z.string().trim().min(1).default(DEFAULT_AGENT_PROFILE_ID),
  prompt: z.string().trim().min(1).max(4000).default(DEFAULT_REVIEW_PROMPT),
});

const configSchema = z.object({
  defaultAction: defaultActionSchema.default({
    agentProfileId: DEFAULT_AGENT_PROFILE_ID,
    modelId: '',
    prompt: DEFAULT_REVIEW_PROMPT,
  }),
  actions: z.array(customActionSchema).max(20).default([]),
});

const LEGACY_DEFAULT_PROMPTS = [
  'Review the changes in this checkout against the task request. Look for correctness issues, regressions, edge cases, and missing tests. Report concrete findings in severity order with file and line references. Do not edit files.',
];

export const upgradeConfig = (config: ReviewConfig): ReviewConfig => ({
  ...config,
  defaultAction: {
    ...config.defaultAction,
    prompt: LEGACY_DEFAULT_PROMPTS.includes(config.defaultAction.prompt) ? DEFAULT_REVIEW_PROMPT : config.defaultAction.prompt,
  },
  actions: config.actions.map((action) => ({
    ...action,
    prompt: LEGACY_DEFAULT_PROMPTS.includes(action.prompt) ? DEFAULT_REVIEW_PROMPT : action.prompt,
  })),
});

export type ReviewAction = z.infer<typeof baseActionSchema>;
export type CustomReviewAction = z.infer<typeof customActionSchema>;
export type ReviewConfig = z.infer<typeof configSchema>;

export const defaultConfig = (): ReviewConfig => ({
  defaultAction: {
    agentProfileId: DEFAULT_AGENT_PROFILE_ID,
    modelId: '',
    prompt: DEFAULT_REVIEW_PROMPT,
  },
  actions: [],
});

const commands = (project: ProjectContext) => {
  const { customCommands, extensionCommands } = project.getCommands();
  return [...extensionCommands, ...customCommands];
};

export const findRegisteredCommand = (project: ProjectContext, prompt: string) => {
  if (!prompt.startsWith('/') || prompt.startsWith('/skill:')) return undefined;
  const [name, ...args] = prompt.slice(1).split(/\s+/);
  const command = commands(project).find((item) => item.name === name);
  if (!command) return undefined;
  if (args.length < command.arguments.filter((arg) => arg.required !== false).length) {
    throw new Error(`Missing arguments for /${name}`);
  }
  return { name, args };
};

export const parseModelId = (modelId: string): { provider: string; model: string } | undefined => {
  const trimmed = modelId.trim();
  if (!trimmed) return undefined;
  const slashIndex = trimmed.indexOf('/');
  if (slashIndex <= 0 || slashIndex === trimmed.length - 1) {
    throw new Error(`Invalid model format: "${modelId}". Expected "provider/model".`);
  }
  return {
    provider: trimmed.slice(0, slashIndex),
    model: trimmed.slice(slashIndex + 1),
  };
};

const normalizeStoredConfig = (raw: unknown): unknown => {
  if (!raw || typeof raw !== 'object') return {};
  const record = raw as Record<string, unknown>;
  const defaultAction =
    record.defaultAction && typeof record.defaultAction === 'object'
      ? record.defaultAction
      : {
          ...(typeof record.agentProfileId === 'string' && { agentProfileId: record.agentProfileId }),
          ...(typeof record.modelId === 'string' && { modelId: record.modelId }),
          ...(typeof record.prompt === 'string' && { prompt: record.prompt }),
        };
  const actions = Array.isArray(record.actions)
    ? record.actions.map((item) => {
        if (!item || typeof item !== 'object') return item;
        const entry = item as Record<string, unknown>;
        return {
          ...entry,
          prompt: typeof entry.prompt === 'string' ? entry.prompt : entry.action,
        };
      })
    : [];
  return { defaultAction, actions };
};

const readProjects = (path: string): Record<string, unknown> => {
  if (!existsSync(path)) return {};
  const parsed = JSON.parse(readFileSync(path, 'utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Invalid review configuration file.');
  }
  return parsed as Record<string, unknown>;
};

export const loadConfig = (path: string, dir: string): ReviewConfig => {
  const stored = readProjects(path)[dir];
  return stored ? upgradeConfig(configSchema.parse(normalizeStoredConfig(stored))) : defaultConfig();
};

export const saveConfig = (path: string, project: ProjectContext, input: unknown): ReviewConfig => {
  const config = configSchema.parse(normalizeStoredConfig(input));
  const profileIds = new Set(project.getAgentProfiles().map((profile) => profile.id));
  if (!profileIds.has(config.defaultAction.agentProfileId)) {
    throw new Error(`Unknown agent profile: ${config.defaultAction.agentProfileId}`);
  }
  parseModelId(config.defaultAction.modelId);
  for (const item of config.actions) {
    if (item.agentProfileId && !profileIds.has(item.agentProfileId)) {
      throw new Error(`Unknown agent profile: ${item.agentProfileId}`);
    }
    parseModelId(item.modelId);
  }
  const projects = readProjects(path);
  projects[project.baseDir] = config;
  writeFileSync(`${path}.tmp`, JSON.stringify(projects, null, 2), {
    mode: 0o600,
  });
  renameSync(`${path}.tmp`, path);
  return config;
};
