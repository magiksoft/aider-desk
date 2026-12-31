import { afterEach, describe, expect, it, vi } from 'vitest';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

import { McpManager } from '../mcp-manager';

import { getShellPath } from '@/utils/shell';

vi.mock('@/logger');
vi.mock('@/utils/shell', () => ({ getShellPath: vi.fn() }));
vi.mock('@modelcontextprotocol/sdk/client/stdio.js', () => ({ StdioClientTransport: vi.fn() }));
vi.mock('@ai-sdk/mcp', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@ai-sdk/mcp')>()),
  createMCPClient: async () => ({ listTools: async () => ({ tools: [] }) }),
}));

const originalPlatform = process.platform;

describe('McpManager - stdio environment', () => {
  afterEach(() => {
    Object.defineProperty(process, 'platform', { value: originalPlatform });
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it('uses the shell PATH instead of a restricted startup PATH without inheriting unrelated variables', async () => {
    const startupPath = '/usr/bin:/bin:/usr/sbin:/sbin';
    const shellPath = `/mock/.nvm/versions/node/v22/bin:/mock/.local/bin:${startupPath}`;
    vi.stubEnv('PATH', startupPath);
    vi.stubEnv('HOME', '/mock');
    vi.stubEnv('PARENT_ONLY', 'private');
    vi.mocked(getShellPath).mockReturnValue(shellPath);

    await new McpManager().getMcpServerTools('test', { command: 'uvx', env: { SERVER_OPTION: 'enabled' } });

    expect(vi.mocked(StdioClientTransport).mock.calls[0][0].env).toEqual({ PATH: shellPath, HOME: '/mock', SERVER_OPTION: 'enabled' });
    expect(process.env.PATH).toBe(startupPath);
  });

  it.each(['/custom/bin', ''])('respects explicit PATH %j without resolving the shell PATH', async (PATH) => {
    const env = { PATH, HOME: '/server' };
    await new McpManager().getMcpServerTools('test', { command: 'node', env });

    expect(getShellPath).not.toHaveBeenCalled();
    expect(vi.mocked(StdioClientTransport).mock.calls[0][0].env).toEqual(env);
  });

  it('keeps the Windows npx wrapper when supplying the shell PATH', async () => {
    Object.defineProperty(process, 'platform', { value: 'win32' });
    vi.mocked(getShellPath).mockReturnValue('C:\\nodejs');

    await new McpManager().getMcpServerTools('test', { command: 'npx', args: ['-y', 'server'] });

    expect(vi.mocked(StdioClientTransport).mock.calls[0][0]).toMatchObject({
      command: 'cmd.exe',
      args: ['/c', 'npx', '-y', 'server'],
      env: { PATH: 'C:\\nodejs' },
    });
  });
});
