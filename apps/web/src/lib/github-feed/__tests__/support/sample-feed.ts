import type {
  GithubFeed,
  GithubFeedCheck,
  GithubFeedConnection,
  GithubFeedDefaultBranch,
  GithubFeedIssue,
  GithubFeedMyPullRequest,
  GithubFeedPullRequest,
  GithubFeedRelease,
  GithubFeedRun,
} from '#lib/api/github-feed-contracts.ts';

/** Feed items as Mission Control sends them, with only what a test cares about spelled out. */
export class SampleFeed {
  /** Where GitHub serves a login's photo at the size the feed asks for. */
  static avatarOf(login: string): string {
    return `https://avatars.githubusercontent.com/${login}?s=40`;
  }

  static connection(
    overrides: Partial<GithubFeedConnection> = {},
  ): GithubFeedConnection {
    return {
      id: 'c-acme',
      accountLogin: 'acme-labs',
      kind: 'owned',
      accountKind: 'organization',
      lastSyncedAt: new Date('2026-11-27T11:55:00Z'),
      lastError: null,
      truncated: false,
      defaultBranchNotice: null,
      ...overrides,
    };
  }

  static pull(
    overrides: Partial<GithubFeedPullRequest> = {},
  ): GithubFeedPullRequest {
    return {
      id: 'PR_1',
      connectionIds: ['c-acme'],
      repository: {
        fullName: 'acme-labs/api',
        url: 'https://github.com/acme-labs/api',
      },
      url: 'https://github.com/acme-labs/api/pull/42',
      updatedAt: new Date('2026-11-27T10:00:00Z'),
      mergedAt: null,
      createdAt: new Date('2026-11-20T08:00:00Z'),
      number: 42,
      title: 'Add rate limits',
      author: 'grace',
      authorAvatarUrl: SampleFeed.avatarOf('grace'),
      authorIsBot: false,
      state: 'open',
      draft: false,
      mergeable: 'mergeable',
      mergeState: 'clean',
      reviewDecision: null,
      headSha: 'abc123',
      closingIssues: [],
      requestedReviewers: [],
      checks: null,
      checksUnreadable: false,
      size: null,
      botReview: null,
      ...overrides,
    };
  }

  static asked(
    overrides: Partial<GithubFeed['reviewRequests'][number]> = {},
  ): GithubFeed['reviewRequests'][number] {
    return { ...SampleFeed.pull(), snoozedUntil: null, ...overrides };
  }

  static myPull(
    overrides: Partial<GithubFeedMyPullRequest> = {},
  ): GithubFeedMyPullRequest {
    return {
      ...SampleFeed.pull(),
      headRef: 'feature/heartbeats',
      failingChecks: [],
      checkCount: 0,
      ...overrides,
    };
  }

  static check(overrides: Partial<GithubFeedCheck> = {}): GithubFeedCheck {
    return {
      name: 'build',
      jobId: null,
      description: null,
      kind: 'check_run',
      app: 'github-actions',
      state: 'success',
      url: null,
      failingSince: null,
      watched: false,
      watchSource: null,
      ...overrides,
    };
  }

  static defaultBranch(
    overrides: Partial<GithubFeedDefaultBranch> = {},
  ): GithubFeedDefaultBranch {
    return {
      repository: {
        fullName: 'acme-labs/api',
        url: 'https://github.com/acme-labs/api',
      },
      connectionIds: ['c-acme'],
      branch: 'main',
      headSha: 'def456',
      state: 'success',
      watchedState: 'none',
      checksTruncated: false,
      checks: [],
      ...overrides,
    };
  }

  static release(
    overrides: Partial<GithubFeedRelease> = {},
  ): GithubFeedRelease {
    return {
      id: 'REL_1',
      connectionIds: ['c-acme'],
      repository: {
        fullName: 'acme-labs/api',
        url: 'https://github.com/acme-labs/api',
      },
      url: 'https://github.com/acme-labs/api/releases/tag/v1.2.0',
      tagName: 'v1.2.0',
      name: 'API 1.2.0',
      author: 'grace',
      authorAvatarUrl: SampleFeed.avatarOf('grace'),
      prerelease: false,
      publishedAt: new Date('2026-11-27T09:00:00Z'),
      ...overrides,
    };
  }

  static run(overrides: Partial<GithubFeedRun> = {}): GithubFeedRun {
    return {
      id: 'RUN_1',
      connectionIds: ['c-acme'],
      repository: {
        fullName: 'acme-labs/api',
        url: 'https://github.com/acme-labs/api',
      },
      url: 'https://github.com/acme-labs/api/actions/runs/9',
      updatedAt: new Date('2026-11-27T09:00:00Z'),
      workflowName: 'CI',
      runNumber: 9,
      branch: 'main',
      headSha: 'def456',
      event: 'push',
      conclusion: 'failure',
      pullRequestId: null,
      ...overrides,
    };
  }

  static issue(overrides: Partial<GithubFeedIssue> = {}): GithubFeedIssue {
    return {
      id: 'I_1',
      connectionIds: ['c-acme'],
      repository: {
        fullName: 'acme-labs/web',
        url: 'https://github.com/acme-labs/web',
      },
      url: 'https://github.com/acme-labs/web/issues/7',
      updatedAt: new Date('2026-11-27T08:00:00Z'),
      number: 7,
      title: 'Dark mode flickers',
      author: 'linus',
      authorAvatarUrl: SampleFeed.avatarOf('linus'),
      assignees: ['ada'],
      ...overrides,
    };
  }

  static feed(overrides: Partial<GithubFeed> = {}): GithubFeed {
    return {
      connections: [SampleFeed.connection()],
      reviewRequests: [],
      myPullRequests: [],
      recentMerges: [],
      releases: [],
      failedRuns: [],
      defaultBranches: [],
      unreadableRepositories: [],
      assignedIssues: [],
      ...overrides,
    };
  }
}
