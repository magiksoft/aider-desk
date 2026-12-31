import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { AcpProviderExtension, isRecord } from '@aiderdesk/acp-client';

import { antigravityTools } from './tools';

import type { AgentFinishedEvent, ExtensionContext, UIComponentDefinition } from '@aiderdesk/extensions';

const configPath = join(__dirname, 'config.json');
const config = (data: unknown) => ({
  executable: isRecord(data) && typeof data.executable === 'string' ? data.executable.trim() : '',
  bridgeTools: isRecord(data) && data.bridgeTools === true,
});
const load = () => config(existsSync(configPath) ? JSON.parse(readFileSync(configPath, 'utf8')) : {});

const localAgy = join(homedir(), '.local', 'bin', 'agy');
const executable = () => load().executable || (existsSync(localAgy) ? localAgy : 'agy');

const launch = () => {
  const directory = join(homedir(), '.gemini', 'antigravity-cli', 'aiderdesk');
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const settings = join(directory, 'settings.json');
  if (!existsSync(settings)) {
    writeFileSync(settings, JSON.stringify({ toolPermission: 'strict', agentMode: '', useG1Credits: false }), { flag: 'wx', mode: 0o600 });
  }
  const saved = JSON.parse(readFileSync(settings, 'utf8'));
  if (saved.toolPermission !== 'strict' || saved.modelProvider || saved.useG1Credits) {
    throw new Error(`Expected strict permissions, Google account sign-in and no credit overage in ${settings}`);
  }
  return {
    command: executable(),
    args: ['acp', '--cli_dir_name', 'aiderdesk', '--process-per-session', '--sandbox', '--include-default-customizations=false'],
    loginHint: 'Sign in with your Google account using agy acp --login, then refresh the model library.',
  };
};

const STATUS_BAR_COMPONENT_ID = 'antigravity-acp-usage-indicator';
const USAGE_TIMEOUT_MS = 10_000;
const USAGE_CACHE_DURATION = 60_000;
const USAGE_CACHE_ERROR_DURATION = 10_000;

type UsageWindow = { fraction: number; resetTime?: string };
type UsageGroup = { name: string; fiveHour?: UsageWindow; weekly?: UsageWindow };

let usageData: UsageGroup[] | undefined;
let usageLastFetchTime = 0;
let usageFailed = false;
let usageInflight: Promise<UsageGroup[] | null> | null = null;

const usageWindow = (bucket: unknown): UsageWindow | undefined => {
  if (!isRecord(bucket) || typeof bucket.remaining_fraction !== 'number') {
    return undefined;
  }
  return {
    fraction: bucket.remaining_fraction,
    resetTime: typeof bucket.reset_time === 'string' && bucket.reset_time ? bucket.reset_time : undefined,
  };
};

const usageGroup = (group: unknown): UsageGroup => {
  if (!isRecord(group)) {
    return { name: 'Antigravity' };
  }
  const buckets = Array.isArray(group.buckets) ? group.buckets : [];
  return {
    name: typeof group.name === 'string' && group.name ? group.name : 'Antigravity',
    fiveHour: usageWindow(buckets.find((bucket) => isRecord(bucket) && bucket.window === '5h')),
    weekly: usageWindow(buckets.find((bucket) => isRecord(bucket) && bucket.window === 'weekly')),
  };
};

const fetchUsage = async (context: ExtensionContext): Promise<UsageGroup[] | null> => {
  try {
    const { stdout } = await promisify(execFile)(executable(), ['usage', '--output-format', 'json'], {
      timeout: USAGE_TIMEOUT_MS,
      maxBuffer: 1024 * 1024,
    });
    const payload: unknown = JSON.parse(stdout);
    const command = isRecord(payload) && isRecord(payload.command) ? payload.command : undefined;
    const data = isRecord(command?.data) ? command.data : undefined;
    const groups = Array.isArray(data?.groups) ? data.groups : [];
    if (!groups.length) {
      throw new Error('agy usage returned no groups');
    }
    return groups.map(usageGroup);
  } catch (error) {
    context.log(`Failed to fetch Antigravity usage: ${error instanceof Error ? error.message : error}`, 'warn');
    return null;
  }
};

const getUsage = async (context: ExtensionContext): Promise<UsageGroup[] | null> => {
  const now = Date.now();
  if (usageData && now - usageLastFetchTime < USAGE_CACHE_DURATION) {
    return usageData;
  }
  if (usageFailed && now - usageLastFetchTime < USAGE_CACHE_ERROR_DURATION) {
    return null;
  }
  if (usageInflight) {
    return usageInflight;
  }
  usageInflight = fetchUsage(context)
    .then((data) => {
      usageData = data ?? undefined;
      usageFailed = data === null;
      usageLastFetchTime = Date.now();
      return data;
    })
    .finally(() => {
      usageInflight = null;
    });
  return usageInflight;
};

export default class AntigravityExtension extends AcpProviderExtension {
  static metadata = {
    name: 'Antigravity ACP',
    version: '1.0.0',
    author: 'wladimiiir',
    description: 'Use your signed-in Antigravity CLI as an ACP agent provider',
    iconUrl: 'https://raw.githubusercontent.com/magiksoft/aider-desk/refs/heads/main/packages/extensions/extensions/antigravity-acp/icon.png',
    capabilities: ['providers'],
  };

  constructor() {
    super({ id: 'antigravity-acp', name: 'Antigravity ACP', launch, mode: 'default', mapper: antigravityTools, bridgeTools: () => load().bridgeTools });
  }

  async onAgentFinished(event: AgentFinishedEvent, context: ExtensionContext): Promise<void> {
    await super.onAgentFinished(event, context);
    usageData = undefined;
    usageFailed = false;
    context.triggerUIDataRefresh(STATUS_BAR_COMPONENT_ID);
  }

  getUIComponents(_context: ExtensionContext): UIComponentDefinition[] {
    const jsx = readFileSync(join(__dirname, 'StatusBarComponent.jsx'), 'utf8');
    return [
      {
        id: STATUS_BAR_COMPONENT_ID,
        placement: 'task-usage-info-bottom',
        jsx,
        loadData: true,
      },
    ];
  }

  async getUIExtensionData(componentId: string, context: ExtensionContext): Promise<unknown> {
    if (componentId !== STATUS_BAR_COMPONENT_ID) {
      return undefined;
    }
    return { groups: await getUsage(context) };
  }

  getConfigComponent() {
    return readFileSync(join(__dirname, 'ConfigComponent.jsx'), 'utf8');
  }
  async getConfigData() {
    return load();
  }
  async saveConfigData(data: unknown) {
    const saved = config(data);
    writeFileSync(configPath, JSON.stringify(saved, null, 2));
    return saved;
  }
}
