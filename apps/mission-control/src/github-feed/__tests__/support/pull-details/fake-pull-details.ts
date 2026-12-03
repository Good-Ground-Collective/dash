import type {
  GuestPullRequestDetailsQuery,
  GuestPullRequestDetailsReader,
  PullRequestDetails,
  PullRequestDetailsQuery,
  PullRequestDetailsReader,
} from '@dash/integrations-core';

/** The details every fake read answers with: one comment, one approval and one closing issue. */
export class PullDetailsFixtures {
  static details(): PullRequestDetails {
    return {
      comments: [
        {
          author: { login: 'grace', avatarUrl: null },
          body: 'Looks close.',
          createdAt: '2026-11-26T10:00:00Z',
          url: 'https://github.com/acme/app/pull/1#issuecomment-1',
        },
      ],
      reviews: [],
      reviewers: [
        {
          login: 'ada',
          state: 'APPROVED',
          submittedAt: '2026-11-26T11:00:00Z',
        },
      ],
      requestedReviewers: [{ kind: 'team', name: 'platform' }],
      closingIssues: [
        {
          repository: 'acme/app',
          number: 5,
          title: 'Broken build badge',
          url: 'https://github.com/acme/app/issues/5',
        },
      ],
      truncated: false,
    };
  }
}

/** An owned pull request reader that answers every query with set details, or fails, and records each query. */
export class FakePullDetails implements PullRequestDetailsReader {
  readonly queries: PullRequestDetailsQuery[] = [];
  details: PullRequestDetails = PullDetailsFixtures.details();
  failure: Error | null = null;

  async read(query: PullRequestDetailsQuery): Promise<PullRequestDetails> {
    this.queries.push(query);
    await Promise.resolve();
    if (this.failure !== null) {
      throw this.failure;
    }
    return this.details;
  }
}

/** The same for guest connections, recording the token each read was made with. */
export class FakeGuestPullDetails implements GuestPullRequestDetailsReader {
  readonly queries: GuestPullRequestDetailsQuery[] = [];
  details: PullRequestDetails = PullDetailsFixtures.details();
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
