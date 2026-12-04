import { describe, expect, it } from 'vitest';
import { HttpGithubFeed } from '#lib/api/github-feed.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';

class RecordingFetch {
  readonly calls: { url: string; init: RequestInit | undefined }[] = [];
  private readonly response: () => Response;

  constructor(props: { response: () => Response }) {
    this.response = props.response;
  }

  readonly fetch: typeof fetch = async (input, init) => {
    this.calls.push({ url: String(input), init });
    return this.response();
  };
}

const wire = {
  connections: [
    {
      id: '5b0e4d1c-0000-4000-8000-000000000001',
      accountLogin: 'acme',
      kind: 'owned',
      accountKind: 'organization',
      lastSyncedAt: '2026-11-27T11:55:00.000Z',
      lastError: null,
      truncated: false,
    },
  ],
  reviewRequests: [],
  myPullRequests: [
    {
      id: 'PR_1',
      connectionIds: ['5b0e4d1c-0000-4000-8000-000000000001'],
      repository: { fullName: 'acme/web', url: 'https://github.com/acme/web' },
      url: 'https://github.com/acme/web/pull/1',
      updatedAt: '2026-11-27T08:00:00.000Z',
      mergedAt: null,
      createdAt: '2026-11-20T08:00:00.000Z',
      number: 1,
      title: 'Add dark mode',
      author: 'ada',
      state: 'open',
      draft: false,
      mergeable: 'mergeable',
      mergeState: null,
      reviewDecision: null,
      headSha: 'a1b2c3d',
      requestedReviewers: [],
      checks: null,
      failingChecks: [
        {
          name: 'build',
          kind: 'check_run',
          app: 'github-actions',
          url: 'https://github.com/acme/web/actions/runs/9',
        },
      ],
      checkCount: 1,
    },
  ],
  recentMerges: [],
  releases: [],
  failedRuns: [],
  defaultBranches: [
    {
      repository: { fullName: 'acme/web', url: 'https://github.com/acme/web' },
      connectionIds: ['c-acme'],
      branch: 'main',
      headSha: 'c0ffee',
      state: 'failure',
      watchedState: 'failing',
      checksTruncated: false,
      checks: [
        {
          name: 'build',
          kind: 'check_run',
          app: 'github-actions',
          state: 'failure',
          url: 'https://github.com/acme/web/actions/runs/9',
          failingSince: '2026-11-24T08:00:00.000Z',
          watched: true,
          watchSource: 'rule',
        },
      ],
    },
  ],
  assignedIssues: [
    {
      id: 'I_1',
      connectionIds: ['5b0e4d1c-0000-4000-8000-000000000001'],
      repository: { fullName: 'acme/web', url: 'https://github.com/acme/web' },
      url: 'https://github.com/acme/web/issues/7',
      updatedAt: '2026-11-27T08:00:00.000Z',
      number: 7,
      title: 'Dark mode flickers',
      author: null,
      assignees: ['ada'],
    },
  ],
};

describe('HttpGithubFeed', () => {
  it('reads the feed with credentials and turns timestamps into dates', async () => {
    const recording = new RecordingFetch({
      response: () => Response.json(wire),
    });
    const feed = new HttpGithubFeed({
      baseUrl: 'https://api.example.test/mc',
      fetch: recording.fetch,
    });

    const answer = await feed.get();

    expect(recording.calls[0]?.url).toBe(
      'https://api.example.test/mc/integrations/github/feed',
    );
    expect(recording.calls[0]?.init?.credentials).toBe('include');
    expect(answer.connections[0]?.lastSyncedAt).toEqual(
      new Date('2026-11-27T11:55:00Z'),
    );
    expect(answer.assignedIssues[0]?.updatedAt).toBeInstanceOf(Date);
    expect(answer.defaultBranches[0]?.checks[0]?.failingSince).toEqual(
      new Date('2026-11-24T08:00:00Z'),
    );
    expect(answer.defaultBranches[0]?.checks[0]?.jobId).toBeNull();
    expect(answer.myPullRequests[0]?.failingChecks[0]?.jobId).toBeNull();
    expect(answer.myPullRequests[0]?.createdAt).toEqual(
      new Date('2026-11-20T08:00:00Z'),
    );
    expect(answer.myPullRequests[0]?.mergeState).toBeNull();
    expect(answer.unreadableRepositories).toEqual([]);
    expect(answer.connections[0]?.defaultBranchNotice).toBeNull();
  });

  it('rejects with Mission Control’s code when signed out', async () => {
    const feed = new HttpGithubFeed({
      baseUrl: 'https://api.example.test',
      fetch: new RecordingFetch({
        response: () =>
          Response.json({ code: 'SIGN_IN_REQUIRED' }, { status: 401 }),
      }).fetch,
    });

    await expect(feed.get()).rejects.toMatchObject({
      name: 'MissionControlError',
      code: 'SIGN_IN_REQUIRED',
    });
    await expect(feed.get()).rejects.toBeInstanceOf(MissionControlError);
  });

  it('rejects a row whose link isn’t http(s)', async () => {
    const bad = structuredClone(wire);
    const issue = bad.assignedIssues[0];
    if (issue !== undefined) issue.url = 'javascript:alert(1)';
    const feed = new HttpGithubFeed({
      baseUrl: 'https://api.example.test',
      fetch: new RecordingFetch({ response: () => Response.json(bad) }).fetch,
    });

    await expect(feed.get()).rejects.toMatchObject({
      issues: [expect.objectContaining({ path: ['assignedIssues', 0, 'url'] })],
    });
  });
});

describe('HttpGithubFeed author photos', () => {
  const feedWith = (authorAvatarUrl?: string) => {
    const [first] = wire.myPullRequests;
    if (first === undefined) {
      throw new TypeError('The wire has no pull request');
    }
    const pull =
      authorAvatarUrl === undefined ? first : { ...first, authorAvatarUrl };
    return new HttpGithubFeed({
      baseUrl: 'https://api.example.test',
      fetch: new RecordingFetch({
        response: () => Response.json({ ...wire, myPullRequests: [pull] }),
      }).fetch,
    });
  };

  it('reads the author’s photo', async () => {
    const answer = await feedWith(
      'https://avatars.githubusercontent.com/u/1?s=40',
    ).get();

    expect(answer.myPullRequests[0]?.authorAvatarUrl).toBe(
      'https://avatars.githubusercontent.com/u/1?s=40',
    );
  });

  it('reads a pull request from an older Mission Control without a photo as null', async () => {
    const answer = await feedWith().get();

    expect(answer.myPullRequests[0]?.authorAvatarUrl).toBeNull();
  });
});

describe('HttpGithubFeed against an older Mission Control', () => {
  it('reads a connection without accountKind as null', async () => {
    const legacy = {
      ...wire,
      connections: wire.connections.map(
        ({ id, accountLogin, kind, lastSyncedAt, lastError, truncated }) => ({
          id,
          accountLogin,
          kind,
          lastSyncedAt,
          lastError,
          truncated,
        }),
      ),
    };
    const feed = new HttpGithubFeed({
      baseUrl: 'https://api.example.test',
      fetch: new RecordingFetch({ response: () => Response.json(legacy) })
        .fetch,
    });

    const answer = await feed.get();

    expect(answer.connections[0]?.accountKind).toBeNull();
  });
});

describe('HttpGithubFeed pull request size and bot review', () => {
  it('reads a pull request from an older response as having no size or bot review', async () => {
    const feed = new HttpGithubFeed({
      baseUrl: 'https://api.example.test',
      fetch: new RecordingFetch({ response: () => Response.json(wire) }).fetch,
    });

    const [pullRequest] = (await feed.get()).myPullRequests;

    expect(pullRequest?.size).toBeNull();
    expect(pullRequest?.botReview).toBeNull();
  });

  it('reads the size and the bot review a pull request carries', async () => {
    const [pullRequest] = wire.myPullRequests;
    const feed = new HttpGithubFeed({
      baseUrl: 'https://api.example.test',
      fetch: new RecordingFetch({
        response: () =>
          Response.json({
            ...wire,
            myPullRequests: [
              {
                ...pullRequest,
                size: { additions: 5, deletions: 2, changedFiles: 1 },
                botReview: {
                  state: 'changes_requested',
                  submittedAt: '2026-11-27T09:00:00.000Z',
                  current: false,
                },
              },
            ],
          }),
      }).fetch,
    });

    const [read] = (await feed.get()).myPullRequests;

    expect(read?.size).toEqual({ additions: 5, deletions: 2, changedFiles: 1 });
    expect(read?.botReview).toEqual({
      state: 'changes_requested',
      submittedAt: new Date('2026-11-27T09:00:00Z'),
      current: false,
    });
  });
});
