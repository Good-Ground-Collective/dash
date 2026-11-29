import type {
  GithubFeedCheck,
  GithubFeedDefaultBranch,
} from '#lib/api/github-feed-contracts.ts';
import { SampleFeed } from './sample-feed.ts';

export const now = new Date('2026-11-27T12:00:00Z');
export const threeDaysAgo = new Date('2026-11-24T10:00:00Z');

/** Feed pieces for the CI view, with only what a test cares about spelled out. */
export class CiSamples {
  static watchedFailing(name: string): GithubFeedCheck {
    return SampleFeed.check({
      name,
      state: 'failure',
      watched: true,
      watchSource: 'rule',
      failingSince: threeDaysAgo,
    });
  }

  static branch(
    fullName: string,
    watchedState: GithubFeedDefaultBranch['watchedState'],
    checks: GithubFeedCheck[],
    connectionIds: string[] = ['c-acme'],
  ): GithubFeedDefaultBranch {
    return SampleFeed.defaultBranch({
      repository: { fullName, url: `https://github.com/${fullName}` },
      connectionIds,
      watchedState,
      checks,
    });
  }

  static failingPull(overrides: Parameters<typeof SampleFeed.myPull>[0] = {}) {
    return SampleFeed.myPull({
      id: 'PR_FAIL',
      number: 141,
      title: 'Ingest heartbeats',
      url: 'https://github.com/acme-labs/api/pull/141',
      checks: { state: 'failure', success: 7, failure: 2, pending: 0 },
      failingChecks: [
        {
          name: 'test',
          kind: 'check_run',
          app: null,
          jobId: null,
          description: null,
          url: 'https://github.com/acme-labs/api/runs/1',
        },
        {
          name: 'review',
          kind: 'status',
          app: null,
          jobId: null,
          description: null,
          url: null,
        },
      ],
      checkCount: 9,
      ...overrides,
    });
  }
}
