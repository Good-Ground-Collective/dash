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
   * Whether the pages already pass the cap or reach GitHub's file limit, so a diff over them
   * is truncated and reading further pages adds nothing. Patches are kept in order until one
   * would pass `maxBytes`, so a cut happens exactly when the patch bytes total more than it.
   */
  static truncated(props: {
    pages: readonly (readonly GithubPullFile[])[];
    maxBytes: number;
  }): boolean {
    const files = props.pages.flat();
    const bytes = files.reduce(
      (total, file) =>
        total + (file.patch === null ? 0 : Buffer.byteLength(file.patch)),
      0,
    );
    return bytes > props.maxBytes || files.length >= githubPullFilesLimit;
  }

  /**
   * Walks the files in GitHub's order, measuring each patch in bytes. The first patch that
   * would pass `maxBytes` is marked `cut`, and so is every patch after it, so a hunk is never
   * split and nothing past the cap is kept. A file keeps its metadata either way. Readers
   * stop paging once a patch is cut, so the files of later pages are not listed at all.
   * Truncated when a patch was cut, and also when exactly 3,000 files are listed, which is
   * GitHub's limit. The head commit is not known from files, so readers add it.
   */
  static diff(props: {
    pages: readonly (readonly GithubPullFile[])[];
    maxBytes: number;
  }): Omit<PullRequestDiff, 'headSha'> {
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
      truncated: GithubPullDiffRecords.truncated(props),
      bytes,
      maxBytes,
    };
  }
}
