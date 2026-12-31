import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { LARGE_DIFF_THRESHOLD, useUpdatedFileDiff } from '../useUpdatedFileDiff';
import { useUpdatedFileContents } from '../useUpdatedFileContents';

const api = vi.hoisted(() => ({ getUpdatedFileDiff: vi.fn(), getUpdatedFileContents: vi.fn() }));
vi.mock('@/contexts/ApiContext', () => ({ useApi: () => api }));

const file = { path: 'src/a.ts', additions: 1, deletions: 1, mtimeMs: 1000 };

describe('Updated file revisions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('invalidates changed counts while offscreen and fetches only when visible', async () => {
    api.getUpdatedFileDiff.mockResolvedValueOnce('original').mockResolvedValue('updated');
    const { result, rerender } = renderHook(({ current, visible }) => useUpdatedFileDiff('/base', 'task', current, visible), {
      initialProps: { current: file, visible: true },
    });
    await waitFor(() => expect(result.current.diff).toBe('original'));

    const edited = { ...file, deletions: 2 };
    rerender({ current: edited, visible: false });
    expect(result.current.diff).toBeNull();
    expect(api.getUpdatedFileDiff).toHaveBeenCalledTimes(1);
    rerender({ current: edited, visible: true });
    await waitFor(() => expect(result.current.diff).toBe('updated'));
  });

  it('ignores a late response from a previous revision', async () => {
    let resolveOriginal!: (diff: string) => void;
    const original = new Promise<string>((resolve) => {
      resolveOriginal = resolve;
    });
    api.getUpdatedFileDiff.mockReturnValueOnce(original).mockResolvedValue('latest');
    const { result, rerender } = renderHook((current) => useUpdatedFileDiff('/base', 'task', current), { initialProps: file });
    rerender({ ...file, mtimeMs: 2000 });
    await waitFor(() => expect(result.current.diff).toBe('latest'));

    await act(async () => resolveOriginal('stale'));
    expect(result.current.diff).toBe('latest');
    expect(api.getUpdatedFileDiff).toHaveBeenCalledTimes(2);
  });

  it('requires explicit loading again for a new large revision', async () => {
    const large = { ...file, additions: LARGE_DIFF_THRESHOLD + 1 };
    api.getUpdatedFileDiff.mockResolvedValue('large patch');
    const { result, rerender } = renderHook((current) => useUpdatedFileDiff('/base', 'task', current), { initialProps: large });
    expect(api.getUpdatedFileDiff).not.toHaveBeenCalled();
    act(() => result.current.load());
    await waitFor(() => expect(result.current.diff).toBe('large patch'));

    rerender({ ...large, mtimeMs: 2000 });
    expect(result.current.diff).toBeNull();
    expect(result.current.loading).toBe(false);
    expect(api.getUpdatedFileDiff).toHaveBeenCalledTimes(1);
  });

  it('drops expanded context on a same-count edit and loads fresh contents on the next expansion', async () => {
    api.getUpdatedFileContents
      .mockResolvedValueOnce({ oldContent: 'base', newContent: 'first' })
      .mockResolvedValue({ oldContent: 'base', newContent: 'second' });
    const { result, rerender } = renderHook((current) => useUpdatedFileContents('/base', 'task', current), { initialProps: file });
    act(() => result.current.toggle());
    await waitFor(() => expect(result.current.contents?.newContent).toBe('first'));

    rerender({ ...file, mtimeMs: 2000 });
    expect(result.current.contents).toBeNull();
    expect(result.current.expanded).toBe(false);
    act(() => result.current.toggle());
    await waitFor(() => expect(result.current.contents?.newContent).toBe('second'));
  });
});
