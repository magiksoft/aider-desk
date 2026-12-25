import { SuggestionMode } from '@common/types';
import { EditorView } from '@codemirror/view';
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { PromptField } from '../PromptField';

import { render } from '@/__tests__/render';
import { createMockApi } from '@/__tests__/mocks/api';
import { ApiContext } from '@/contexts/ApiContext';

vi.mock('@/contexts/AgentsContext', () => ({ useAgents: () => ({ getProfiles: () => [] }) }));
vi.mock('@/hooks/useAudioRecorder', () => ({ useAudioRecorder: () => ({ stopRecording: vi.fn() }) }));
vi.mock('../usePromptFieldText', () => ({ usePromptFieldText: () => ({ setText: vi.fn() }) }));

afterEach(() => {
  vi.restoreAllMocks();
});

it('offers a project extension command in a fresh task and submits it without sending a prompt', async () => {
  const createRange = document.createRange.bind(document);
  vi.spyOn(document, 'createRange').mockImplementation(() =>
    Object.assign(createRange(), {
      getClientRects: () => [],
      getBoundingClientRect: () => new DOMRect(),
    }),
  );
  const api = createMockApi();
  const runPrompt = vi.fn();
  vi.mocked(api.getCommands).mockResolvedValue({
    baseDir: '/project',
    customCommands: [],
    extensionCommands: [{ name: 'show-title', description: 'Print the title from index.html', arguments: [] }],
  });
  render(
    <ApiContext.Provider value={api}>
      <PromptField
        baseDir="/project"
        taskId="second"
        mode="agent"
        processing={false}
        isActive
        promptBehavior={{
          suggestionMode: SuggestionMode.Automatically,
          suggestionDelay: 0,
          useVimBindings: false,
          requireCommandConfirmation: { add: false, readOnly: false, model: false, modeSwitching: false },
        }}
        runPrompt={runPrompt}
        savePrompt={vi.fn()}
        onModeChanged={vi.fn()}
        showFileDialog={vi.fn()}
        clearMessages={vi.fn()}
        scrapeWeb={vi.fn()}
        answerQuestion={vi.fn()}
        interruptResponse={vi.fn()}
        runCommand={vi.fn()}
        runTests={vi.fn()}
        redoLastUserPrompt={vi.fn()}
        editUserMessage={vi.fn()}
        clearLogMessages={vi.fn()}
      />
    </ApiContext.Provider>,
  );

  const editor = await screen.findByRole('textbox');
  const view = EditorView.findFromDOM(editor)!;
  act(() => {
    view.dispatch({ changes: { from: 0, insert: '/show' }, selection: { anchor: 5 }, userEvent: 'input.type' });
  });
  const suggestion = await screen.findByRole('option', { name: /show-title/ });
  expect(suggestion).toBeVisible();
  fireEvent.mouseDown(suggestion);
  expect(view.state.doc.toString()).toBe('/show-title');
  fireEvent.keyDown(editor, { key: 'Enter' });
  expect(api.runCustomCommand).toHaveBeenCalledWith('/project', 'second', 'show-title', [], 'agent', undefined);
  expect(runPrompt).not.toHaveBeenCalled();
});
