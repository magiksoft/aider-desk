import { UpdatedFile } from '@common/types';

export const getUpdatedFileRevisionKey = (baseDir: string, taskId: string, file: UpdatedFile | null | undefined): string | null =>
  file
    ? JSON.stringify([
        baseDir,
        taskId,
        file.path,
        file.previousPath,
        file.commitHash,
        file.mtimeMs,
        file.additions,
        file.deletions,
        file.isDeleted,
        file.isUntracked,
      ])
    : null;
