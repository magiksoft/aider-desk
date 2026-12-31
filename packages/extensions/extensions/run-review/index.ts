import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Extension, ExtensionContext, UIComponentDefinition } from '@aiderdesk/extensions';

import { DEFAULT_REVIEW_PROMPT, defaultConfig, loadConfig, saveConfig } from './config';
import { SEVERITIES, extractFindings, filterFindings, lastReport, severityCounts, type Severity, type SeverityFilter } from './findings';
import { runReview } from './review';

const dir = dirname(fileURLToPath(import.meta.url));
const configPath = join(dir, 'config.json');
const componentId = 'run-review-actions';
const editor = readFileSync(join(dir, 'ConfigComponent.jsx'), 'utf8').trim().replace(/;$/, '');
const actions = readFileSync(join(dir, 'TaskActions.jsx'), 'utf8').trim().replace(/;$/, '');

export default class RunReviewExtension implements Extension {
  static metadata = {
    name: 'Run review',
    version: '1.1.0',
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
    const configData = await this.getConfigData(context);
    const task = context.getTaskContext();
    const parentId = task?.data.parentId;
    if (!task || task.data.metadata?.runReview !== true || !parentId) return configData;
    const parent = context.getProjectContext().getTask(parentId);
    const report = parent ? lastReport(await task.getContextMessages()) : '';
    return {
      ...configData,
      reviewOf: {
        parentTaskId: parentId,
        parentName: parent?.data.name ?? '',
        parentState: parent?.data.state ?? '',
        severityCounts: severityCounts(report),
      },
    };
  }

  private async sendFindings(context: ExtensionContext, filter: SeverityFilter) {
    const task = context.getTaskContext();
    const project = context.getProjectContext();
    const parentId = task?.data.parentId;
    if (!task || task.data.metadata?.runReview !== true || !parentId) {
      throw new Error('This action is only available on review tasks created by Run review.');
    }
    const parent = project.getTask(parentId);
    if (!parent) throw new Error('The reviewed task is not available. Open it and try again.');
    const severity = SEVERITIES.includes(filter as Severity) ? filter : 'all';
    const key = `${project.baseDir}:${task.data.id}:send-findings`;
    if (this.running.has(key)) throw new Error('Findings are already being sent.');
    this.running.add(key);
    try {
      const report = lastReport(await task.getContextMessages());
      if (!report) throw new Error('The review has not produced a report yet.');
      const findings = extractFindings(report);
      const selected = filterFindings(findings, severity);
      if (severity !== 'all') {
        if (!findings.length) throw new Error('The last review report has no severity-tagged findings to filter.');
        if (!selected.length) throw new Error(`No findings of severity ${severity} or above in the last review report.`);
      }
      const body = severity === 'all' ? report : selected.map((finding) => finding.text).join('\n\n');
      const childName = task.data.name || task.data.id;
      const intro =
        severity === 'all'
          ? `Review findings from the "${childName}" review task for this task:`
          : `Findings of severity ${severity} and above from the "${childName}" review task for this task:`;
      const prompt = `${intro}\n\n${body}\n\nAddress these findings, or explain why each one does not apply.`;
      await parent.runPrompt(prompt, 'agent');
      return { sent: true, findings: selected.length };
    } finally {
      this.running.delete(key);
    }
  }

  async executeUIExtensionAction(_componentId: string, action: string, args: unknown[], context: ExtensionContext) {
    const task = context.getTaskContext();
    try {
      if (action === 'send-findings') return await this.sendFindings(context, args[0] as SeverityFilter);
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
      if (action === 'run' || action === 'send-findings') task?.addLogMessage('error', message);
      return { error: message };
    }
  }
}
