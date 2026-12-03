import type {
  PullRequestDetails,
  PullRequestDetailsQuery,
  PullRequestDetailsReader,
} from '@dash/integrations-core';

/** An owned pull request reader that answers every query with set details, or fails, and records each query. */
export class FakePullDetails implements PullRequestDetailsReader {
  readonly queries: PullRequestDetailsQuery[] = [];
  details: PullRequestDetails = FakePullDetails.details();
  failure: Error | null = null;

  async read(query: PullRequestDetailsQuery): Promise<PullRequestDetails> {
    this.queries.push(query);
    await Promise.resolve();
    if (this.failure !== null) {
      throw this.failure;
    }
    return this.details;
  }

  /** The details every fake read answers with: one comment, one approval and one closing issue. */
  static details(): PullRequestDetails {
    return {
      description: {
        body: 'Fixes the badge.',
        bodyHtml: '<p>Fixes the badge.</p>',
      },
      comments: [
        {
          author: { login: 'grace', avatarUrl: null },
          body: 'Looks close.',
          bodyHtml: '<p>Looks close.</p>',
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
