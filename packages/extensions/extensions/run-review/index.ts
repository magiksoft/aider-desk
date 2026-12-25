import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Extension, ExtensionContext, UIComponentDefinition } from '@aiderdesk/extensions';

import { DEFAULT_REVIEW_PROMPT, defaultConfig, loadConfig, saveConfig } from './config';
import { runReview } from './review';

const dir = dirname(fileURLToPath(import.meta.url));
const configPath = join(dir, 'config.json');
const componentId = 'run-review-actions';
const editor = readFileSync(join(dir, 'ConfigComponent.jsx'), 'utf8').trim().replace(/;$/, '');
const actions = readFileSync(join(dir, 'TaskActions.jsx'), 'utf8').trim().replace(/;$/, '');

export default class RunReviewExtension implements Extension {
  static metadata = {
    name: 'Run review',
    version: '1.0.0',
    description: 'Start an independent review or a project verification action in a fresh child task',
    author: 'AiderDesk',
    capabilities: ['workflows', 'ui'],
    iconUrl: 'https://raw.githubusercontent.com/magiksoft/aider-desk/refs/heads/main/packages/extensions/extensions/run-review/icon.png',
  };

  private running = new Set<string>();

  getUIComponents(): UIComponentDefinition[] {
    return [
      {
        id: componentId,
        placement: 'task-state-actions',
        loadData: true,
        noDataCache: true,
        jsx: `((Actions, Editor) => props => <Actions key={props.task?.id} {...props} data={{...props.data, Editor}} />)(${actions}, ${editor})`,
      },
    ];
  }

  getConfigComponent() {
    return editor;
  }

  async getConfigData(context: ExtensionContext) {
    const projectDir = context.getProjectDir();
    if (!projectDir) {
      return {
        projectDir: '',
        ...defaultConfig(),
        agentProfiles: [],
        defaultPrompt: DEFAULT_REVIEW_PROMPT,
      };
    }
    const agentProfiles = context
      .getProjectContext()
      .getAgentProfiles()
      .map(({ id, name }) => ({ id, name }));
    try {
      return {
        projectDir,
        ...loadConfig(configPath, projectDir),
        agentProfiles,
        defaultPrompt: DEFAULT_REVIEW_PROMPT,
      };
    } catch {
      return {
        projectDir,
        ...defaultConfig(),
        agentProfiles,
        defaultPrompt: DEFAULT_REVIEW_PROMPT,
        configError: `Cannot read review configuration. Check ${configPath}.`,
      };
    }
  }

  async saveConfigData(config: unknown, context: ExtensionContext) {
    if (!context.getProjectDir()) return;
    const saved = saveConfig(configPath, context.getProjectContext(), config);
    context.triggerUIDataRefresh(componentId);
    return saved;
  }

  async getUIExtensionData(_componentId: string, context: ExtensionContext) {
    return this.getConfigData(context);
  }

  async executeUIExtensionAction(_componentId: string, action: string, args: unknown[], context: ExtensionContext) {
    const task = context.getTaskContext();
    try {
      if (!task || task.data.state !== 'READY_FOR_REVIEW') throw new Error('Task is not ready for review.');
      const project = context.getProjectContext();
      if (action === 'save') return await this.saveConfigData(args[0], context);
      if (action !== 'run') throw new Error('Unknown review action.');
      const config = loadConfig(configPath, project.baseDir);
      const [index, confirmedPrompt] = args;
      const selected = typeof index === 'number' ? config.actions[index] : undefined;
      if (args.length && (!selected || selected.prompt !== confirmedPrompt)) {
        throw new Error('Review action changed. Reopen the menu and try again.');
      }
      const key = `${project.baseDir}:${task.data.id}`;
      if (this.running.has(key)) throw new Error('Review already running for this task.');
      this.running.add(key);
      try {
        return { taskId: await runReview(project, task, config, selected) };
      } finally {
        this.running.delete(key);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (action === 'run') task?.addLogMessage('error', message);
      return { error: message };
    }
  }
}
