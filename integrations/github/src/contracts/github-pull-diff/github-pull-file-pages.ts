import {
  GithubPullDiffRecords,
  githubPullFilesLimit,
  githubPullFilesPageSize,
} from '#src/contracts/github-pull-diff/github-pull-diff-records.ts';
import type { GithubPullFile } from '#src/contracts/github-pull-diff/github-pull-files-response.ts';

const lastReadablePage = githubPullFilesLimit / githubPullFilesPageSize;

/** One page of a pull request's files, and the last page GitHub says there is. */
export interface GithubPullFilesPage {
  files: GithubPullFile[];
  lastPage: number;
}

/** Decides how many pages of a pull request's files are worth reading, for every reader. */
export class GithubPullFilePages {
  /**
   * Reads page 1, then each following page only once the one before it is in. Reading stops
   * at the last page GitHub lists, at GitHub's 30th page, or once the pages in hand already
   * pass `maxBytes`. Patches are measured, never parsed, so the stop check stays cheap.
   */
  static async read(props: {
    page: (number: number) => Promise<GithubPullFilesPage>;
    maxBytes: number;
  }): Promise<GithubPullFile[][]> {
    const first = await props.page(1);
    const lastPage = Math.min(first.lastPage, lastReadablePage);
    const pages = [first.files];
    while (
      pages.length < lastPage &&
      !GithubPullDiffRecords.truncated({ pages, maxBytes: props.maxBytes })
    ) {
      const next = await props.page(pages.length + 1);
      pages.push(next.files);
    }
    return pages;
  }
}
