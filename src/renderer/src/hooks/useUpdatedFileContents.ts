import { useCallback, useEffect, useState } from 'react';
import { UpdatedFile } from '@common/types';

import { useApi } from '@/contexts/ApiContext';
import { getUpdatedFileRevisionKey } from '@/utils/updated-file';

type LoadedContents = {
  key: string;
  data: { oldContent: string; newContent: string };
};

/**
 * Lazily fetches full old/new file contents for expandable context diffs on demand.
 * Nothing is fetched until load() is called. Contents are tied to the file they were
 * loaded for — changing the file invalidates them automatically.
 */
export const useUpdatedFileContents = (baseDir: string, taskId: string, file: UpdatedFile | null | undefined) => {
  const api = useApi();
  const [loaded, setLoaded] = useState<LoadedContents | null>(null);
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  const key = getUpdatedFileRevisionKey(baseDir, taskId, file);
  const filePath = file?.path;
  const commitHash = file?.commitHash;
  const previousPath = file?.previousPath;
  const contents = loaded?.key === key ? loaded.data : null;
  const expanded = key !== null && expandedKey === key;
  const loading = expanded && !contents;

  const load = useCallback(() => setExpandedKey(key), [key]);
  const toggle = useCallback(() => {
    if (expanded) {
      setExpandedKey(null);
    } else {
      load();
    }
  }, [expanded, load]);

  useEffect(() => {
    if (!loading || !key || !filePath || !taskId || !baseDir) {
      return;
    }
    let cancelled = false;
    api
      .getUpdatedFileContents(baseDir, taskId, filePath, commitHash, previousPath)
      .then((data) => {
        if (!cancelled) {
          setLoaded({ key, data });
        }
      })
      .catch((error) => {
        // eslint-disable-next-line no-console
        console.error('Failed to fetch file contents:', error);
        if (!cancelled) {
          setExpandedKey(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [api, baseDir, taskId, key, loading, filePath, commitHash, previousPath]);

  return { contents, loading, load, expanded, toggle };
};
