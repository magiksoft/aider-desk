import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { AutonomyMode } from '@aiderdesk/extensions';
import type { ContextMessage, ProjectContext, TaskContext } from '@aiderdesk/extensions';

import { findRegisteredCommand, parseModelId, type CustomReviewAction, type ReviewConfig } from './config';

const text = (message: ContextMessage): string => {
  if (message.role !== 'user' && message.role !== 'assistant') return '';
  return typeof message.content === 'string' ? message.content : message.content.map((part) => (part.type === 'text' ? part.text : '')).join('\n');
};

const buildReviewPrompt = async (parent: TaskContext, instructions: string) => {
  const messages = await parent.getContextMessages();
  const firstRequest = messages.find((message) => message.role === 'user' && text(message).trim());
  const requestText = firstRequest ? text(firstRequest).trim().slice(0, 4000) : '';
  const parts = [instructions.trim()];
  if (parent.data.name) parts.push(`Task: ${parent.data.name}`);
  if (parent.data.worktree?.baseBranch) parts.push(`Base branch: ${parent.data.worktree.baseBranch}`);
  if (requestText && requestText !== parent.data.name) {
    parts.push(`Original request:\n${requestText}`);
  }
  return parts.join('\n\n');
};

const checkout = (task: TaskContext) => {
  const dir = task.getTaskDir();
  const worktree = task.data.workingMode === 'worktree';
  const expected = worktree ? task.data.worktree?.path : task.data.baseDir;
  if (dir !== expected || !statSync(dir, { throwIfNoEntry: false })?.isDirectory() || (worktree && !existsSync(join(dir, '.git')))) {
    throw new Error('The task checkout is unavailable. Restore it before reviewing.');
  }
  return dir;
};

const resolveReviewTarget = async (project: ProjectContext, parent: TaskContext, config: ReviewConfig, action?: CustomReviewAction) => {
  const profileId = action?.agentProfileId || config.defaultAction.agentProfileId;
  const profile = project.getAgentProfiles().find((item) => item.id === profileId);
  if (!profile) {
    throw new Error(`Agent profile "${profileId}" not found. Update the Run review configuration.`);
  }
  const configuredModel = parseModelId(action?.modelId || '') ?? parseModelId(config.defaultAction.modelId);
  if (configuredModel) {
    return { profile, ...configuredModel };
  }
  if (profile.provider && profile.model) {
    return { profile, provider: profile.provider, model: profile.model };
  }
  const parentProfile = await parent.getTaskAgentProfile();
  if (parentProfile?.provider && parentProfile.model) {
    return { profile, provider: parentProfile.provider, model: parentProfile.model };
  }
  throw new Error('Select a model in Run review configuration or on the task before reviewing.');
};

export const runReview = async (project: ProjectContext, parent: TaskContext, config: ReviewConfig, action?: CustomReviewAction) => {
  const dir = checkout(parent);
  const rawPrompt = action ? action.prompt : config.defaultAction.prompt;
  const command = findRegisteredCommand(project, rawPrompt);
  const target = command ? undefined : await resolveReviewTarget(project, parent, config, action);
  const prompt = command ? undefined : action ? action.prompt.trim() : await buildReviewPrompt(parent, config.defaultAction.prompt);
  if (parent.data.state !== 'READY_FOR_REVIEW' || checkout(parent) !== dir) {
    throw new Error('Task changed. Reopen the review.');
  }
  const name = `${action?.label ?? 'Review'}: ${parent.data.name || parent.data.id}`;
  const created = await project.createTask({
    parentId: parent.data.id,
    name,
    activate: true,
    addInitialContextFiles: false,
    autonomyMode: AutonomyMode.Autonomous,
    ...(target && {
      agentProfileId: target.profile.id,
      provider: target.provider,
      model: target.model,
    }),
  });
  const child = project.getTask(created.id);
  if (!child || child.data.id === parent.data.id || child.data.parentId !== parent.data.id) {
    throw new Error('Could not open a new review child task.');
  }
  try {
    if (
      checkout(parent) !== dir ||
      checkout(child) !== dir ||
      child.data.workingMode !== parent.data.workingMode ||
      child.data.autonomyMode !== AutonomyMode.Autonomous
    ) {
      throw new Error('Review child did not inherit the correct checkout or autonomy mode.');
    }
    await child.updateTask({
      name,
      currentMode: 'agent',
      metadata: { ...child.data.metadata, runReview: true },
    });
    if (command) {
      await child.runCustomCommand(command.name, command.args, 'agent');
    } else if (prompt) {
      const result = await child.runPrompt(prompt, 'agent');
      if (!result.length || !text(result[result.length - 1]).trim()) {
        child.addLogMessage('warning', 'Review ended without a report. Check the agent messages and model settings.', true);
      }
    }
    return child.data.id;
  } catch (error) {
    child.addLogMessage('error', `Review failed: ${error instanceof Error ? error.message : String(error)}`, true);
    throw error;
  }
};
