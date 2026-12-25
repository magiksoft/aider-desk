import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { type ChangeEvent, type KeyboardEvent } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AvailableExtension, InstalledExtension, ProjectData, SettingsData } from '@common/types';
import { AIDER_DESK_EXTENSIONS_REPO_URL } from '@common/extensions';

import { ExtensionsSettings } from '../ExtensionsSettings';

import { useApi } from '@/contexts/ApiContext';
import { createMockApi } from '@/__tests__/mocks/api';
import { showErrorNotification } from '@/utils/notifications';

const createMockAvailableExtension = (overrides: Partial<AvailableExtension> = {}): AvailableExtension => ({
  id: 'test-extension',
  name: 'Test Extension',
  version: '1.0.0',
  description: 'A test extension',
  author: 'Test Author',
  type: 'single',
  repositoryUrl: AIDER_DESK_EXTENSIONS_REPO_URL,
  hasDependencies: false,
  capabilities: ['tools'],
  ...overrides,
});

const createMockLoadedExtension = (overrides: Partial<InstalledExtension> = {}): InstalledExtension => ({
  id: 'test-extension',
  metadata: {
    name: 'Test Extension',
    version: '1.0.0',
    description: 'A test extension',
    author: 'Test Author',
    capabilities: ['tools'],
  },
  filePath: '/mock/path/to/extension.js',
  initialized: true,
  ...overrides,
});

interface ButtonProps {
  children?: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  [key: string]: unknown;
}

interface IconButtonProps {
  icon?: React.ReactNode;
  onClick?: () => void;
  tooltip?: string;
}

interface InputProps {
  value?: string;
  onChange?: (e: ChangeEvent<HTMLInputElement>) => void;
  placeholder?: string;
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void;
  wrapperClassName?: string;
}

interface ToggleProps {
  checked?: boolean;
  onChange?: (checked: boolean) => void;
  disabled?: boolean;
  'aria-label'?: string;
}

// t returns the key (with name interpolation) to make assertions deterministic.
const mockT = (key: string, params?: Record<string, unknown>) => {
  if (params?.host) {
    return `${key}:${params.host}`;
  }
  if (params?.name) {
    return `${key}.${params.name}`;
  }
  return key;
};

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: mockT,
    i18n: { changeLanguage: vi.fn() },
  }),
}));

vi.mock('@/utils/notifications', () => ({
  showSuccessNotification: vi.fn(),
  showErrorNotification: vi.fn(),
}));

vi.mock('@/contexts/ApiContext', () => ({
  useApi: vi.fn(),
}));

vi.mock('@/components/common/Button', () => ({
  Button: ({ children, onClick, disabled, ...props }: ButtonProps) => (
    <button onClick={onClick} disabled={disabled} {...props}>
      {children}
    </button>
  ),
}));

vi.mock('@/components/common/IconButton', () => ({
  IconButton: ({ icon, onClick, tooltip }: IconButtonProps) => (
    <button onClick={onClick} title={tooltip} data-testid="icon-button">
      {icon}
    </button>
  ),
}));

vi.mock('@/components/common/Input', () => ({
  Input: ({ value, onChange, placeholder, onKeyDown, wrapperClassName }: InputProps) => (
    <input
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      onKeyDown={onKeyDown}
      className={wrapperClassName}
      data-testid={placeholder?.includes('search') ? 'search-input' : 'repository-url-input'}
    />
  ),
}));

vi.mock('@/components/common/Toggle', () => ({
  Toggle: ({ checked, onChange, disabled, 'aria-label': ariaLabel }: ToggleProps) => (
    <label>
      <input
        type="checkbox"
        checked={checked}
        onChange={() => onChange && onChange(!checked)}
        disabled={disabled}
        aria-label={ariaLabel}
        data-testid="toggle"
      />
    </label>
  ),
}));

const switchToAvailableTab = () => {
  fireEvent.click(screen.getByText('settings.extensions.tabs.available'));
};

const findIconButtonByTitle = (title: string): HTMLElement | undefined =>
  screen.queryAllByTestId('icon-button').find((btn) => btn.getAttribute('title') === title);

describe('ExtensionsSettings', () => {
  let mockApi: ReturnType<typeof createMockApi>;
  let mockSettings: SettingsData;
  let mockSetSettings: (settings: SettingsData) => void;

  beforeEach(() => {
    vi.clearAllMocks();

    mockApi = createMockApi();
    mockSettings = {
      extensions: {
        customRepositories: [],
        disabled: [],
      },
    } as unknown as SettingsData;
    mockSetSettings = vi.fn();

    vi.mocked(useApi).mockReturnValue(mockApi);
  });

  describe('Marketplace search and creation', () => {
    const projects = ['/alpha', '/delta'].map((baseDir) => ({ baseDir, settings: {} }) as ProjectData);
    const onTaskStarted = vi.fn();
    const renderMarketplace = (selectedProjectContext?: string) => {
      render(
        <ExtensionsSettings
          settings={mockSettings}
          setSettings={mockSetSettings}
          openProjects={projects}
          selectedProjectContext={selectedProjectContext}
          onTaskStarted={onTaskStarted}
        />,
      );
      switchToAvailableTab();
    };
    const search = (value: string) => fireEvent.change(screen.getByTestId('search-input'), { target: { value } });
    const createActions = () => screen.getAllByRole('button', { name: 'settings.extensions.create.action' });
    const start = () => screen.getByRole('button', { name: 'settings.extensions.create.start' });
    const edit = (value: string) => fireEvent.change(screen.getByLabelText('settings.extensions.create.request'), { target: { value } });

    beforeEach(() => {
      mockApi.getInstalledExtensions.mockResolvedValue([]);
      mockApi.getAvailableExtensions.mockResolvedValue([createMockAvailableExtension()]);
      mockApi.getSkills.mockResolvedValue([{ name: 'create-extension', location: 'builtin', description: '' }]);
    });

    it('offers creation on a miss, preserves search on cancel and never runs anything implicitly', async () => {
      renderMarketplace();
      await screen.findByText('Test Extension');
      expect(createActions()).toHaveLength(1);
      search('show title');
      expect(screen.getByText('settings.extensions.search.noMatches')).toBeVisible();
      expect(screen.getByText('settings.extensions.create.invitation')).toBeVisible();
      expect(screen.queryByText('settings.extensions.available.allInstalled')).not.toBeInTheDocument();
      expect(createActions()).toHaveLength(2);
      fireEvent.click(createActions()[1]);
      expect(screen.getByLabelText('settings.extensions.create.request')).toHaveValue('show title');
      edit('edited draft');
      fireEvent.click(screen.getByText('common.cancel'));
      expect(screen.getByTestId('search-input')).toHaveValue('show title');
      fireEvent.click(screen.getByText('settings.extensions.search.clear'));
      expect(screen.getByText('Test Extension')).toBeVisible();
      expect(mockApi.createNewTask).not.toHaveBeenCalled();
      expect(mockApi.activateSkill).not.toHaveBeenCalled();
      expect(mockApi.runPrompt).not.toHaveBeenCalled();
      expect(mockApi.installExtension).not.toHaveBeenCalled();
      expect(mockSetSettings).not.toHaveBeenCalled();
    });

    it('resets source and capability filters together with the search', async () => {
      mockApi.getAvailableExtensions.mockResolvedValue([
        createMockAvailableExtension(),
        createMockAvailableExtension({ id: 'two', name: 'Two', capabilities: ['commands'] }),
      ]);
      renderMarketplace();
      await screen.findByText('Two');
      fireEvent.click(findIconButtonByTitle('settings.extensions.filters')!);
      fireEvent.click(screen.getByText('commands'));
      fireEvent.click(screen.getByText('settings.extensions.source.allSources'));
      fireEvent.click(screen.getByRole('option', { name: 'settings.extensions.source.community' }));
      expect(screen.queryByText('settings.extensions.create.invitation')).not.toBeInTheDocument();
      search('missing');
      fireEvent.click(screen.getByText('settings.extensions.search.clear'));
      expect(screen.getByTestId('search-input')).toHaveValue('');
      expect(screen.getByText('Two')).toBeVisible();
      expect(screen.getByText('Test Extension')).toBeVisible();
    });

    it('distinguishes load errors, an empty catalog, and a fully installed catalog with usable rows', async () => {
      mockApi.getAvailableExtensions.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([]);
      renderMarketplace();
      search('missing');
      expect(await screen.findByRole('alert')).toHaveTextContent('settings.extensions.errors.loadAvailable');
      expect(screen.queryByText('settings.extensions.search.noMatches')).not.toBeInTheDocument();
      fireEvent.click(screen.getByText('common.refresh'));
      expect(await screen.findByText('settings.extensions.available.empty')).toBeVisible();
      expect(screen.queryByText('settings.extensions.create.invitation')).not.toBeInTheDocument();
      search('');
      mockApi.getInstalledExtensions.mockResolvedValue([createMockLoadedExtension()]);
      fireEvent.click(findIconButtonByTitle('common.refresh')!);
      expect(await screen.findByText('settings.extensions.available.allInstalled')).toBeVisible();
      expect(screen.getByRole('checkbox')).toBeEnabled();
      search('missing');
      expect(screen.queryByText('settings.extensions.available.allInstalled')).not.toBeInTheDocument();
      expect(createActions()).toHaveLength(2);
    });

    it('requires an explicit host for a global task and runs the edited request only after activation', async () => {
      renderMarketplace();
      await screen.findByText('Test Extension');
      search('show title');
      fireEvent.click(createActions()[1]);
      fireEvent.click(screen.getByText('alpha'));
      fireEvent.click(screen.getByRole('option', { name: 'delta' }));
      edit('   ');
      expect(start()).toBeDisabled();
      edit('Make /show-title');
      expect(mockApi.createNewTask).not.toHaveBeenCalled();
      const activation = Promise.withResolvers<boolean>();
      mockApi.activateSkill.mockReturnValueOnce(activation.promise);
      fireEvent.click(start());
      await waitFor(() => expect(mockApi.activateSkill).toHaveBeenCalledWith('/delta', 'mock-task-id', 'create-extension'));
      expect(mockApi.createNewTask).toHaveBeenCalledWith(
        '/delta',
        expect.objectContaining({ mode: 'agent', activate: true, workingMode: 'local', addInitialContextFiles: false }),
      );
      expect(start()).toBeDisabled();
      expect(mockApi.runPrompt).not.toHaveBeenCalled();
      activation.resolve(true);
      await waitFor(() => expect(onTaskStarted).toHaveBeenCalledWith('/delta'));
      expect(mockApi.runPrompt).toHaveBeenCalledWith(
        '/delta',
        'mock-task-id',
        'settings.extensions.create.globalPrompt:/delta\nsettings.extensions.create.requestPrefix\nMake /show-title',
        'agent',
      );
      expect(mockApi.installExtension).not.toHaveBeenCalled();
      expect(mockSetSettings).not.toHaveBeenCalled();
    });

    it('shows the selected project, lets the user confirm scope, and uses the same host and target', async () => {
      renderMarketplace('/alpha');
      await screen.findByText('Test Extension');
      fireEvent.click(createActions()[0]);
      expect(screen.getByRole('button', { name: 'alpha' })).toBeVisible();
      expect(screen.getAllByRole('radio')[0]).toBeChecked();
      fireEvent.click(screen.getByText('settings.extensions.create.global'));
      fireEvent.click(screen.getByText('settings.extensions.create.project'));
      edit('Show title');
      fireEvent.click(start());
      await waitFor(() => expect(mockApi.runPrompt).toHaveBeenCalledWith('/alpha', 'mock-task-id', expect.stringContaining('projectPrompt:/alpha'), 'agent'));
      expect(mockApi.activateSkill).toHaveBeenCalledWith('/alpha', 'mock-task-id', 'create-extension');
      expect(onTaskStarted).toHaveBeenCalledWith('/alpha');
      expect(mockApi.installExtension).not.toHaveBeenCalled();
    });

    it.each([true, false])('explains why a project is needed without starting a task (onboarding: %s)', async (onboarding) => {
      render(<ExtensionsSettings settings={mockSettings} setSettings={mockSetSettings} onboarding={onboarding} />);
      if (!onboarding) {
        switchToAvailableTab();
      }
      await screen.findByText('Test Extension');
      fireEvent.click(createActions()[0]);
      expect(screen.getByText('settings.extensions.create.noProject')).toBeVisible();
      expect(screen.queryByText('settings.extensions.create.start')).not.toBeInTheDocument();
      expect(mockApi.createNewTask).not.toHaveBeenCalled();
      expect(mockApi.runPrompt).not.toHaveBeenCalled();
    });

    it('does not use a shadowing skill or prompt after activation fails and reuses the task on retry', async () => {
      mockApi.getSkills.mockResolvedValueOnce([{ name: 'create-extension', location: 'project', description: '' }]);
      mockApi.activateSkill.mockResolvedValueOnce(false);
      renderMarketplace('/alpha');
      await screen.findByText('Test Extension');
      fireEvent.click(createActions()[0]);
      edit('Show title');
      fireEvent.click(start());
      expect(await screen.findByRole('alert')).toHaveTextContent('settings.extensions.create.skillError');
      expect(mockApi.activateSkill).not.toHaveBeenCalled();
      fireEvent.click(start());
      expect(await screen.findByRole('alert')).toHaveTextContent('settings.extensions.create.skillError');
      expect(mockApi.runPrompt).not.toHaveBeenCalled();
      expect(onTaskStarted).not.toHaveBeenCalled();
      expect(mockApi.createNewTask).toHaveBeenCalledOnce();
    });

    it('keeps ordinary installs scoped to the marketplace project', async () => {
      mockApi.installExtension.mockResolvedValue({ success: true });
      renderMarketplace('/delta');
      fireEvent.click(await screen.findByText('settings.extensions.install'));
      await waitFor(() => expect(mockApi.getInstalledExtensions).toHaveBeenCalledTimes(2));
      expect(mockApi.installExtension).toHaveBeenCalledWith('test-extension', AIDER_DESK_EXTENSIONS_REPO_URL, '/delta');
      expect(mockApi.createNewTask).not.toHaveBeenCalled();
    });
  });

  describe('Extension Install/Uninstall Operations', () => {
    it('should successfully install an extension', async () => {
      const extension = createMockAvailableExtension();

      mockApi.getInstalledExtensions.mockResolvedValue([]);
      mockApi.getAvailableExtensions.mockResolvedValue([extension]);
      mockApi.installExtension.mockResolvedValue({ success: true });

      render(<ExtensionsSettings settings={mockSettings} setSettings={mockSetSettings} />);

      switchToAvailableTab();

      const installButton = await screen.findByText('settings.extensions.install');
      fireEvent.click(installButton);

      await waitFor(() => {
        expect(mockApi.installExtension).toHaveBeenCalledWith(extension.id, extension.repositoryUrl, undefined);
      });
    });

    it('should handle install failure gracefully', async () => {
      const extension = createMockAvailableExtension();

      mockApi.getInstalledExtensions.mockResolvedValue([]);
      mockApi.getAvailableExtensions.mockResolvedValue([extension]);
      mockApi.installExtension.mockResolvedValue({ success: false });

      render(<ExtensionsSettings settings={mockSettings} setSettings={mockSetSettings} />);

      switchToAvailableTab();

      const installButton = await screen.findByText('settings.extensions.install');
      fireEvent.click(installButton);

      await waitFor(() => {
        expect(mockApi.installExtension).toHaveBeenCalled();
      });

      // Should not reload installed extensions on failure
      expect(mockApi.getInstalledExtensions).toHaveBeenCalledTimes(1);
    });

    it('should show npm-not-found error when npm is not installed', async () => {
      const extension = createMockAvailableExtension();

      mockApi.getInstalledExtensions.mockResolvedValue([]);
      mockApi.getAvailableExtensions.mockResolvedValue([extension]);
      mockApi.installExtension.mockResolvedValue({ success: false, error: 'npm-not-found' });

      render(<ExtensionsSettings settings={mockSettings} setSettings={mockSetSettings} />);

      switchToAvailableTab();

      const installButton = await screen.findByText('settings.extensions.install');
      fireEvent.click(installButton);

      await waitFor(() => {
        expect(mockApi.installExtension).toHaveBeenCalled();
      });

      expect(showErrorNotification).toHaveBeenCalledWith('settings.extensions.errors.npmNotFound', false);
    });

    it('should successfully uninstall an extension from the installed list', async () => {
      const extension = createMockLoadedExtension();

      mockApi.getInstalledExtensions.mockResolvedValueOnce([extension]).mockResolvedValueOnce([]);
      mockApi.getAvailableExtensions.mockResolvedValue([]);
      mockApi.uninstallExtension.mockResolvedValue(true);

      render(<ExtensionsSettings settings={mockSettings} setSettings={mockSetSettings} />);

      await waitFor(() => {
        expect(screen.getByText('Test Extension')).toBeInTheDocument();
      });

      const uninstallButton = findIconButtonByTitle('settings.extensions.uninstall');
      expect(uninstallButton).toBeTruthy();
      fireEvent.click(uninstallButton!);

      await waitFor(() => {
        expect(mockApi.uninstallExtension).toHaveBeenCalledWith(extension.filePath, undefined);
      });
    });

    it('should handle uninstall failure gracefully', async () => {
      const extension = createMockLoadedExtension();

      mockApi.getInstalledExtensions.mockResolvedValue([extension]);
      mockApi.getAvailableExtensions.mockResolvedValue([]);
      mockApi.uninstallExtension.mockResolvedValue(false);

      render(<ExtensionsSettings settings={mockSettings} setSettings={mockSetSettings} />);

      await waitFor(() => {
        expect(screen.getByText('Test Extension')).toBeInTheDocument();
      });

      const uninstallButton = findIconButtonByTitle('settings.extensions.uninstall');
      fireEvent.click(uninstallButton!);

      await waitFor(() => {
        expect(mockApi.uninstallExtension).toHaveBeenCalled();
      });

      // Should not reload (second call) on failure
      expect(mockApi.getInstalledExtensions).toHaveBeenCalledTimes(1);
    });
  });

  describe('Source Filtering', () => {
    it('should render extensions from different sources with a source badge', async () => {
      const officialExt = createMockAvailableExtension({ id: 'official-ext', name: 'Official Ext', repositoryUrl: AIDER_DESK_EXTENSIONS_REPO_URL });
      const customExt = createMockAvailableExtension({ id: 'custom-ext', name: 'Custom Ext', repositoryUrl: 'https://github.com/custom/extensions' });

      mockApi.getInstalledExtensions.mockResolvedValue([]);
      mockApi.getAvailableExtensions.mockResolvedValue([officialExt, customExt]);

      render(<ExtensionsSettings settings={mockSettings} setSettings={mockSetSettings} />);

      switchToAvailableTab();

      await waitFor(() => {
        expect(screen.getByText('Official Ext')).toBeInTheDocument();
        expect(screen.getByText('Custom Ext')).toBeInTheDocument();
      });

      // On the "All" view, both an Official and a Custom source badge are visible.
      expect(screen.getByText('settings.extensions.source.official')).toBeInTheDocument();
      expect(screen.getByText(/settings\.extensions\.source\.custom/)).toBeInTheDocument();
    });
  });

  describe('Repository Management', () => {
    const openManageSources = async () => {
      switchToAvailableTab();
      await waitFor(() => {
        expect(findIconButtonByTitle('settings.extensions.sources.manage')).toBeTruthy();
      });
      fireEvent.click(findIconButtonByTitle('settings.extensions.sources.manage')!);
      await waitFor(() => {
        expect(screen.getByTestId('repository-url-input')).toBeInTheDocument();
      });
    };

    it('should add a new repository from the manage sources dialog', async () => {
      const newRepoUrl = 'https://github.com/new/extensions';

      mockApi.getInstalledExtensions.mockResolvedValue([]);
      mockApi.getAvailableExtensions.mockResolvedValue([]);

      render(<ExtensionsSettings settings={mockSettings} setSettings={mockSetSettings} />);

      await openManageSources();

      const input = screen.getByTestId('repository-url-input');
      fireEvent.change(input, { target: { value: newRepoUrl } });

      fireEvent.click(screen.getByText('settings.extensions.repositories.add'));

      expect(mockSetSettings).toHaveBeenCalledWith(
        expect.objectContaining({
          extensions: expect.objectContaining({
            customRepositories: expect.arrayContaining([newRepoUrl]),
          }),
        }),
      );
    });

    it('should prevent adding duplicate repositories', async () => {
      mockApi.getInstalledExtensions.mockResolvedValue([]);
      mockApi.getAvailableExtensions.mockResolvedValue([]);

      render(<ExtensionsSettings settings={mockSettings} setSettings={mockSetSettings} />);

      await openManageSources();

      const input = screen.getByTestId('repository-url-input');
      fireEvent.change(input, { target: { value: AIDER_DESK_EXTENSIONS_REPO_URL } });

      fireEvent.click(screen.getByText('settings.extensions.repositories.add'));

      expect(mockSetSettings).not.toHaveBeenCalled();
      expect(showErrorNotification).toHaveBeenCalledWith('settings.extensions.errors.repositoryExists');
    });

    it('should remove a custom repository and format its name', async () => {
      const customRepoUrl = 'https://github.com/org-name/repo-name';

      mockSettings = {
        ...mockSettings,
        extensions: {
          customRepositories: [customRepoUrl],
          disabled: [],
        },
      } as unknown as SettingsData;

      mockApi.getInstalledExtensions.mockResolvedValue([]);
      mockApi.getAvailableExtensions.mockResolvedValue([]);

      render(<ExtensionsSettings settings={mockSettings} setSettings={mockSetSettings} />);

      await openManageSources();

      // Formatted GitHub name is shown
      expect(screen.getByText('org-name/repo-name')).toBeInTheDocument();

      const removeButton = findIconButtonByTitle('settings.extensions.repositories.remove');
      expect(removeButton).toBeTruthy();
      fireEvent.click(removeButton!);

      expect(mockSetSettings).toHaveBeenCalledWith(
        expect.objectContaining({
          extensions: expect.objectContaining({
            customRepositories: expect.not.arrayContaining([customRepoUrl]),
          }),
        }),
      );
    });
  });

  describe('Enable/Disable Extensions', () => {
    it('should toggle extension enabled state', async () => {
      const extension = createMockLoadedExtension();

      mockApi.getInstalledExtensions.mockResolvedValue([extension]);
      mockApi.getAvailableExtensions.mockResolvedValue([]);

      render(<ExtensionsSettings settings={mockSettings} setSettings={mockSetSettings} />);

      await waitFor(() => {
        expect(screen.getByTestId('toggle')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('toggle'));

      expect(mockSetSettings).toHaveBeenCalledWith(
        expect.objectContaining({
          extensions: expect.objectContaining({
            disabled: expect.arrayContaining([extension.filePath]),
          }),
        }),
      );
    });

    it('should re-enable a disabled extension', async () => {
      const extension = createMockLoadedExtension();

      mockSettings = {
        ...mockSettings,
        extensions: {
          customRepositories: [],
          disabled: [extension.filePath],
        },
      } as unknown as SettingsData;

      mockApi.getInstalledExtensions.mockResolvedValue([extension]);
      mockApi.getAvailableExtensions.mockResolvedValue([]);

      render(<ExtensionsSettings settings={mockSettings} setSettings={mockSetSettings} />);

      await waitFor(() => {
        expect(screen.getByTestId('toggle')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('toggle'));

      expect(mockSetSettings).toHaveBeenCalledWith(
        expect.objectContaining({
          extensions: expect.objectContaining({
            disabled: expect.not.arrayContaining([extension.filePath]),
          }),
        }),
      );
    });
  });

  describe('Version Display', () => {
    it('should show the latest version in the version chip when an update is available', async () => {
      const installed = createMockLoadedExtension();
      const available = createMockAvailableExtension({ version: '2.0.0' });

      mockApi.getInstalledExtensions.mockResolvedValue([installed]);
      mockApi.getAvailableExtensions.mockResolvedValue([available]);

      render(<ExtensionsSettings settings={mockSettings} setSettings={mockSetSettings} />);

      await waitFor(() => {
        expect(screen.getByText('v1.0.0 → v2.0.0')).toBeInTheDocument();
      });
    });

    it('should show only the installed version when no update is available', async () => {
      const installed = createMockLoadedExtension();
      const available = createMockAvailableExtension();

      mockApi.getInstalledExtensions.mockResolvedValue([installed]);
      mockApi.getAvailableExtensions.mockResolvedValue([available]);

      render(<ExtensionsSettings settings={mockSettings} setSettings={mockSetSettings} />);

      await waitFor(() => {
        expect(screen.getByText('v1.0.0')).toBeInTheDocument();
      });
    });
  });

  describe('Extension Details Dialog', () => {
    it('should open the details dialog with the README when a row is clicked', async () => {
      const extension = createMockAvailableExtension({ readmeContent: '# Hello Readme' });

      mockApi.getInstalledExtensions.mockResolvedValue([]);
      mockApi.getAvailableExtensions.mockResolvedValue([extension]);

      render(<ExtensionsSettings settings={mockSettings} setSettings={mockSetSettings} />);

      switchToAvailableTab();

      const row = await screen.findByText('Test Extension');
      fireEvent.click(row);

      await waitFor(() => {
        expect(screen.getByText('Hello Readme')).toBeInTheDocument();
      });

      // Dialog exposes the install action in its footer
      const dialog = screen.getByText('Hello Readme').closest('[data-dialog-open="true"]');
      expect(dialog).toBeTruthy();
      expect(within(dialog as HTMLElement).getByText('settings.extensions.install')).toBeInTheDocument();
    });
  });

  describe('Onboarding Mode', () => {
    it('shows the available list by default without tabs, scope selector or source management', async () => {
      const extension = createMockAvailableExtension();

      mockApi.getInstalledExtensions.mockResolvedValue([]);
      mockApi.getAvailableExtensions.mockResolvedValue([extension]);

      render(<ExtensionsSettings settings={mockSettings} setSettings={mockSetSettings} onboarding />);

      expect(await screen.findByText('Test Extension')).toBeInTheDocument();
      expect(screen.getByText('settings.extensions.install')).toBeInTheDocument();

      expect(screen.queryByText('settings.extensions.tabs.installed')).not.toBeInTheDocument();
      expect(screen.queryByText('settings.extensions.tabs.available')).not.toBeInTheDocument();
      expect(findIconButtonByTitle('settings.extensions.sources.manage')).toBeUndefined();
    });

    it('marks an installed extension in the available list with its own actions', async () => {
      const installed = createMockLoadedExtension();
      const available = createMockAvailableExtension({ version: '2.0.0' });

      mockApi.getInstalledExtensions.mockResolvedValue([installed]);
      mockApi.getAvailableExtensions.mockResolvedValue([available]);

      render(<ExtensionsSettings settings={mockSettings} setSettings={mockSetSettings} onboarding />);

      expect(await screen.findByText('Test Extension')).toBeInTheDocument();
      expect(screen.queryByText('settings.extensions.install')).not.toBeInTheDocument();
      expect(screen.getByText('settings.extensions.update')).toBeInTheDocument();
      expect(screen.getByTestId('toggle')).toBeInTheDocument();
      expect(findIconButtonByTitle('settings.extensions.uninstall')).toBeTruthy();
    });
  });
});
