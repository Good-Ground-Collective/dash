import type {
  GuestPullRequestDetailsQuery,
  GuestPullRequestDetailsReader,
  PullRequestDetails,
} from '@dash/integrations-core';

import { FakePullDetails } from '#src/github-feed/__tests__/support/pull-details/fake-pull-details.ts';

/** Fakes the guest pull request details reader, recording the token each read was made with. */
export class FakeGuestPullDetails implements GuestPullRequestDetailsReader {
  readonly queries: GuestPullRequestDetailsQuery[] = [];
  details: PullRequestDetails = FakePullDetails.details();
  failure: Error | null = null;

  async read(query: GuestPullRequestDetailsQuery): Promise<PullRequestDetails> {
    this.queries.push(query);
    await Promise.resolve();
    if (this.failure !== null) {
      throw this.failure;
    }
    return this.details;
  }
}
