// @vitest-environment jsdom

import { runInNewContext } from 'node:vm';

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Fragment, createElement, useState, type ComponentType, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { transpileJsxString } from '../../../../common/src/jsx-transpiler';
import RunReview from '../index';
import { DEFAULT_REVIEW_PROMPT } from '../config';

vi.mock('@aiderdesk/extensions', () => import('../../../src/runtime'));

const source = new RunReview().getUIComponents()[0].jsx;
const factory = runInNewContext(transpileJsxString(source).replace('export default', '')) as (react: object) => ComponentType<Record<string, unknown>>;
const Actions = factory({ Fragment, createElement, useState });

const setup = () => ({
  task: { id: 'one', state: 'READY_FOR_REVIEW' },
  executeExtensionAction: vi.fn().mockResolvedValue({ taskId: 'child' }),
  models: [
    { id: 'claude-sonnet', providerId: 'anthropic' },
    { id: 'gpt-5', providerId: 'openai' },
  ],
  providers: [
    { id: 'anthropic', disabled: false },
    { id: 'openai', disabled: false },
  ],
  data: {
    projectDir: '/project',
    defaultAction: {
      agentProfileId: 'reviewer',
      modelId: '',
      prompt: DEFAULT_REVIEW_PROMPT,
    },
    defaultPrompt: DEFAULT_REVIEW_PROMPT,
    agentProfiles: [
      { id: 'reviewer', name: 'Reviewer' },
      { id: 'custom-reviewer', name: 'Custom Reviewer' },
    ],
    actions: [
      { label: 'Launch', agentProfileId: '', modelId: '', prompt: '/run-dev' },
      { label: 'Skill review', agentProfileId: '', modelId: '', prompt: '/skill:aider-desk-review' },
    ],
  },
  ui: {
    SplitButton: ({ children, onClick, actions }: { children: ReactNode; onClick: () => void; actions: { label: string; onClick: () => void }[] }) =>
      createElement(
        'div',
        null,
        createElement('button', { onClick }, children),
        ...actions.map((item) => createElement('button', { onClick: item.onClick }, item.label)),
      ),
    ConfirmDialog: ({
      children,
      onConfirm,
      onCancel,
      confirmButtonText,
    }: {
      children: ReactNode;
      onConfirm: () => void;
      onCancel: () => void;
      confirmButtonText: string;
    }) =>
      createElement(
        'div',
        null,
        children,
        createElement('button', { onClick: onCancel }, 'Cancel'),
        createElement('button', { onClick: onConfirm }, confirmButtonText),
      ),
    Button: ({ children, onClick }: { children: ReactNode; onClick: () => void }) => createElement('button', { onClick }, children),
    IconButton: ({ icon, onClick, 'data-testid': testId }: { icon: ReactNode; onClick?: () => void; 'data-testid'?: string }) =>
      createElement('button', { onClick, 'data-testid': testId }, icon),
    Input: ({ value, onChange, placeholder, 'aria-label': ariaLabel }: { value: string; onChange: () => void; placeholder?: string; 'aria-label'?: string }) =>
      createElement('input', { value, onChange, placeholder, 'aria-label': ariaLabel }),
    Select: ({
      value,
      onChange,
      options,
    }: {
      value: string;
      onChange: (value: string) => void;
      options: { value: string; label: string }[];
    }) =>
      createElement(
        'select',
        { 'aria-label': 'Agent profile', value, onChange: (e: { target: { value: string } }) => onChange(e.target.value) },
        ...options.map((opt) => createElement('option', { key: opt.value, value: opt.value }, opt.label)),
      ),
    ModelSelector: ({
      selectedModelId,
      onChange,
      models,
      labelOnNull,
    }: {
      selectedModelId: string | null;
      onChange: (model: { providerId: string; id: string } | null) => void;
      models: { providerId: string; id: string }[];
      labelOnNull?: string;
    }) =>
      createElement(
        'button',
        {
          onClick: () => onChange(models[0] ?? null),
        },
        selectedModelId || labelOnNull || 'Select model',
      ),
    TextArea: 'textarea',
  },
});

afterEach(cleanup);

describe('review menu', () => {
  it('only submits a review on click, never on a state transition', async () => {
    const props = setup();
    const view = render(createElement(Actions, { ...props, task: { state: 'IN_PROGRESS' } }));
    expect(screen.queryByText('Run review')).toBeNull();
    view.rerender(createElement(Actions, props));
    expect(props.executeExtensionAction).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Run review'));
    await waitFor(() => expect(props.executeExtensionAction).toHaveBeenCalledWith('run'));
  });

  it('confirms non-skill commands but runs /skill: commands directly', async () => {
    const props = setup();
    render(createElement(Actions, props));
    fireEvent.click(screen.getByText('Launch'));
    expect(screen.getByText('/run-dev')).toBeTruthy();
    fireEvent.click(screen.getByText('Cancel'));
    expect(props.executeExtensionAction).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Launch'));
    fireEvent.click(screen.getByText('Run command'));
    await waitFor(() => expect(props.executeExtensionAction).toHaveBeenCalledWith('run', 0, '/run-dev'));

    fireEvent.click(screen.getByText('Skill review'));
    await waitFor(() => expect(props.executeExtensionAction).toHaveBeenCalledWith('run', 1, '/skill:aider-desk-review'));
  });

  it('lets the user configure default action and custom actions with per-action models and icon buttons', async () => {
    const props = setup();
    render(createElement(Actions, props));
    fireEvent.click(screen.getByText('Configure'));

    const profileSelects = screen.getAllByLabelText('Agent profile');
    fireEvent.change(profileSelects[0], { target: { value: 'custom-reviewer' } });
    // The visible placeholder and the (invisible) ModelSelector trigger share the same label text
    fireEvent.click(screen.getAllByText('Profile or task model')[1]);
    fireEvent.change(screen.getByLabelText('Default review prompt'), { target: { value: 'Focus on security.' } });

    // Clear default model via IconButton and re-select
    fireEvent.click(screen.getByTestId('clear-default-model'));
    expect(screen.getAllByText('Profile or task model').length).toBeGreaterThan(0);

    // Remove second existing action via IconButton
    fireEvent.click(screen.getByTestId('remove-action-1'));

    // Add a new custom action with its own model
    fireEvent.click(screen.getByText('Add action'));
    const labels = screen.getAllByLabelText('Action label');
    const prompts = screen.getAllByLabelText('Action prompt');
    fireEvent.change(labels[1], { target: { value: 'Tests' } });
    fireEvent.change(prompts[1], { target: { value: '/skill:writing-tests' } });
    const defaultModelButtons = screen.getAllByText('Default model');
    // Two custom actions render [visible span, hidden trigger] pairs; click the hidden trigger of the new action
    fireEvent.click(defaultModelButtons[3]);

    fireEvent.click(screen.getByText('Save'));
    await waitFor(() =>
      expect(props.executeExtensionAction).toHaveBeenCalledWith('save', {
        defaultAction: {
          agentProfileId: 'custom-reviewer',
          modelId: '',
          prompt: 'Focus on security.',
        },
        actions: [
          { label: 'Launch', agentProfileId: '', modelId: '', prompt: '/run-dev' },
          { label: 'Tests', agentProfileId: '', modelId: 'anthropic/claude-sonnet', prompt: '/skill:writing-tests' },
        ],
      }),
    );
  });
});
