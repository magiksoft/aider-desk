import { useCallback, useEffect, useState } from 'react';
import { UpdatedFile } from '@common/types';

import { useApi } from '@/contexts/ApiContext';
import { getUpdatedFileRevisionKey } from '@/utils/updated-file';

// Files with more changed lines than this show a "load diff" placeholder instead of auto-fetching
export const LARGE_DIFF_THRESHOLD = 1000;

type CachedDiff = {
  diff: string;
  revision: string;
};

type UseUpdatedFileDiffResult = {
  diff: string | null;
  loading: boolean;
  isLarge: boolean;
  load: () => void;
};

/**
 * Lazily fetches the diff for an updated file from the backend on demand.
 * Small diffs are fetched automatically; files above LARGE_DIFF_THRESHOLD wait
 * for an explicit load() call (GitHub-style "large file" gate).
 */
export const useUpdatedFileDiff = (baseDir: string, taskId: string, file: UpdatedFile | null | undefined, enabled = true): UseUpdatedFileDiffResult => {
  const api = useApi();
  const [cache, setCache] = useState(() => new Map<string, CachedDiff>());
  const [failedRevision, setFailedRevision] = useState<string | null>(null);
  const [requestedRevision, setRequestedRevision] = useState<string | null>(null);

  const filePath = file?.path;
  const commitHash = file?.commitHash;
  const previousPath = file?.previousPath;
  const key = JSON.stringify([filePath, commitHash]);
  const revision = getUpdatedFileRevisionKey(baseDir, taskId, file);
  const cached = cache.get(key);
  const diff = cached?.revision === revision ? cached.diff : null;
  const isLarge = !!file && file.additions + file.deletions > LARGE_DIFF_THRESHOLD;
  const shouldFetch = enabled && !!baseDir && !!taskId && !!filePath && diff === null && (!isLarge || requestedRevision === revision);

  const load = useCallback(() => setRequestedRevision(revision), [revision]);

  useEffect(() => {
    if (!shouldFetch || !filePath || !revision) {
      return;
    }

    let cancelled = false;
    const fetchDiff = async () => {
      try {
        const result = await api.getUpdatedFileDiff(baseDir, taskId, filePath, commitHash, previousPath);
        if (!cancelled) {
          setCache((prev) => new Map(prev).set(key, { revision, diff: result }));
        }
      } catch (error) {
        // eslint-disable-next-line no-console
        console.error('Failed to fetch file diff:', error);
        if (!cancelled) {
          setFailedRevision(revision);
        }
      }
    };

    void fetchDiff();
    return () => {
      cancelled = true;
    };
  }, [api, baseDir, taskId, key, revision, shouldFetch, filePath, commitHash, previousPath]);

  const failed = shouldFetch && failedRevision === revision;
  return { diff: failed ? '' : diff, loading: shouldFetch && !failed, isLarge, load };
};
