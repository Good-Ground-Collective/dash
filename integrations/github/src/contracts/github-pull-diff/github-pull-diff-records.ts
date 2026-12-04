import { Buffer } from 'node:buffer';

import type {
  PullRequestDiff,
  PullRequestDiffFile,
} from '@dash/integrations-core';

import { GithubPullDiffHunks } from '#src/contracts/github-pull-diff/github-pull-diff-hunks.ts';
import type { GithubPullFile } from '#src/contracts/github-pull-diff/github-pull-files-response.ts';

/** Files GitHub returns per page of a pull request's files. */
export const githubPullFilesPageSize = 100;

/** GitHub lists at most 3,000 files of a pull request, which is 30 pages. */
export const githubPullFilesLimit = 3000;

/** Maps pages of GitHub's pull request files to the provider-neutral diff, within a byte cap. */
export class GithubPullDiffRecords {
  /**
   * Walks the files in GitHub's order, measuring each patch in bytes. The first patch that
   * would pass `maxBytes` is marked `cut`, and so is every patch after it, so a hunk is never
   * split and nothing past the cap is kept. A file keeps its metadata either way. Truncated
   * when a patch was cut or GitHub's file limit is reached.
   */
  static diff(props: {
    pages: readonly (readonly GithubPullFile[])[];
    maxBytes: number;
  }): PullRequestDiff {
    const { maxBytes } = props;
    const all = props.pages.flat();
    let bytes = 0;
    let cut = false;

    const files = all.map((file): PullRequestDiffFile => {
      const metadata = {
        path: file.path,
        previousPath: file.previousPath,
        status: file.status,
        additions: file.additions,
        deletions: file.deletions,
      };
      if (file.patch === null) {
        return { ...metadata, patch: 'absent', hunks: [] };
      }

      const size = Buffer.byteLength(file.patch);
      if (cut || bytes + size > maxBytes) {
        cut = true;
        return { ...metadata, patch: 'cut', hunks: [] };
      }

      bytes += size;
      return {
        ...metadata,
        patch: 'present',
        hunks: GithubPullDiffHunks.parse({
          path: file.path,
          patch: file.patch,
        }),
      };
    });

    return {
      files,
      truncated: cut || all.length >= githubPullFilesLimit,
      bytes,
      maxBytes,
    };
  }
}
