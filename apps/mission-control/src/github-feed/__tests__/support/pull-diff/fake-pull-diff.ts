import type {
  PullRequestDiff,
  PullRequestDiffQuery,
  PullRequestDiffReader,
} from '@dash/integrations-core';

/** An owned diff reader that answers every query with a set diff, or fails, and records each query. */
export class FakePullDiff implements PullRequestDiffReader {
  readonly queries: PullRequestDiffQuery[] = [];
  diff: PullRequestDiff = FakePullDiff.diff();
  failure: Error | null = null;

  async read(query: PullRequestDiffQuery): Promise<PullRequestDiff> {
    this.queries.push(query);
    await Promise.resolve();
    if (this.failure !== null) {
      throw this.failure;
    }
    return this.diff;
  }

  /** The diff every fake read answers with: one modified file of one hunk. */
  static diff(): PullRequestDiff {
    return {
      headSha: 'f00dcafe',
      files: [
        {
          path: 'src/app.ts',
          previousPath: null,
          status: 'modified',
          additions: 1,
          deletions: 1,
          patch: 'present',
          hunks: [
            {
              id: 'src/app.ts@-1,1+1,1',
              header: '@@ -1 +1 @@',
              section: '',
              oldStart: 1,
              oldLines: 1,
              newStart: 1,
              newLines: 1,
              lines: [
                { kind: 'removed', text: 'old', oldLine: 1, newLine: null },
                { kind: 'added', text: 'new', oldLine: null, newLine: 1 },
              ],
            },
          ],
        },
      ],
      truncated: false,
      bytes: 24,
      maxBytes: 120_000,
    };
  }
}
