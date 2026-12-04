import type {
  GuestPullRequestDiffQuery,
  GuestPullRequestDiffReader,
  PullRequestDiff,
} from '@dash/integrations-core';

import { FakePullDiff } from '#src/github-feed/__tests__/support/pull-diff/fake-pull-diff.ts';

/** Fakes the guest diff reader, recording the token each read was made with. */
export class FakeGuestPullDiff implements GuestPullRequestDiffReader {
  readonly queries: GuestPullRequestDiffQuery[] = [];
  diff: PullRequestDiff = FakePullDiff.diff();
  failure: Error | null = null;

  async read(query: GuestPullRequestDiffQuery): Promise<PullRequestDiff> {
    this.queries.push(query);
    await Promise.resolve();
    if (this.failure !== null) {
      throw this.failure;
    }
    return this.diff;
  }
}
