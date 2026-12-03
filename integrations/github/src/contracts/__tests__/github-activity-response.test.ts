import { describe, expect, it } from 'vitest';

import { ActivityNodes } from '#src/__tests__/support/activity-nodes.ts';
import { GithubActivityRecords } from '#src/contracts/github-activity-records.ts';
import { githubPullRequestNodeSchema } from '#src/contracts/github-activity-response.ts';

const { pullRequestNode } = ActivityNodes;

type PullRequestAuthor = {
  login: string;
  avatarUrl?: string;
  __typename?: string;
} | null;

describe('GithubActivityRecords pull request authors', () => {
  const photo = 'https://avatars.githubusercontent.com/grace?s=40';
  const read = (author: PullRequestAuthor) =>
    GithubActivityRecords.pullRequest(
      githubPullRequestNodeSchema.parse({
        ...pullRequestNode({ number: 1 }),
        author,
      }),
    );

  it('carries the author’s photo', () => {
    expect(read({ login: 'grace', avatarUrl: photo })).toMatchObject({
      author: 'grace',
      authorAvatarUrl: photo,
    });
  });

  it('keeps the author and drops a photo URL that is missing or not a URL', () => {
    expect(read({ login: 'grace' })).toMatchObject({
      author: 'grace',
      authorAvatarUrl: null,
    });
    expect(read({ login: 'grace', avatarUrl: 'not a url' })).toMatchObject({
      author: 'grace',
      authorAvatarUrl: null,
    });
  });

  it('keeps the author and drops a photo URL that is not http or https', () => {
    for (const avatarUrl of [
      'javascript:alert(1)',
      'data:image/png;base64,AAAA',
    ]) {
      expect(read({ login: 'grace', avatarUrl })).toMatchObject({
        author: 'grace',
        authorAvatarUrl: null,
      });
    }
  });

  it('has no photo for a deleted account', () => {
    expect(read(null)).toMatchObject({ author: null, authorAvatarUrl: null });
  });
});

describe('GithubActivityRecords pull request size and reviews', () => {
  const { reviewNode } = ActivityNodes;
  const read = (latestReviews: ReturnType<typeof reviewNode>[] = []) =>
    GithubActivityRecords.pullRequest(
      githubPullRequestNodeSchema.parse(
        pullRequestNode({ number: 1, latestReviews }),
      ),
    );

  it('reports how big the change is', () => {
    expect(read().size).toEqual({
      additions: 120,
      deletions: 30,
      changedFiles: 6,
    });
  });

  it('reports each reviewer’s review with the commit it was left on', () => {
    expect(
      read([
        reviewNode({
          author: 'octo-bot',
          authorType: 'Bot',
          state: 'APPROVED',
          submittedAt: '2026-11-26T12:00:00Z',
          commitOid: 'abc123',
        }),
      ]).latestReviews,
    ).toEqual([
      {
        login: 'octo-bot',
        bot: true,
        state: 'APPROVED',
        commitSha: 'abc123',
        submittedAt: '2026-11-26T12:00:00Z',
      },
    ]);
  });
});

describe('GithubActivityRecords pull request reviews that are not verdicts', () => {
  const { reviewNode } = ActivityNodes;
  const read = (latestReviews: ReturnType<typeof reviewNode>[]) =>
    GithubActivityRecords.pullRequest(
      githubPullRequestNodeSchema.parse(
        pullRequestNode({ number: 1, latestReviews }),
      ),
    );

  it('marks a review by a person as not a bot', () => {
    expect(
      read([reviewNode({ author: 'jdoe-reviewer', state: 'APPROVED' })])
        .latestReviews,
    ).toMatchObject([{ login: 'jdoe-reviewer', bot: false }]);
  });

  it('has a null commit for a review whose commit GitHub no longer has, and ghost for a deleted reviewer', () => {
    expect(
      read([reviewNode({ author: null, state: 'COMMENTED', commitOid: null })])
        .latestReviews,
    ).toMatchObject([{ login: 'ghost', bot: false, commitSha: null }]);
  });

  it('drops reviews that are still pending', () => {
    expect(
      read([
        reviewNode({ author: 'jdoe-reviewer', state: 'PENDING' }),
        reviewNode({
          author: 'jdoe-reviewer',
          state: 'APPROVED',
          submittedAt: null,
        }),
      ]).latestReviews,
    ).toEqual([]);
  });

  it('has no reviews when the selection did not ask for them', () => {
    expect(
      GithubActivityRecords.pullRequest(
        githubPullRequestNodeSchema.parse({
          ...pullRequestNode({ number: 1 }),
          latestReviews: undefined,
        }),
      ).latestReviews,
    ).toEqual([]);
  });
});

describe('GithubActivityRecords pull request author kind', () => {
  const read = (author: PullRequestAuthor) =>
    GithubActivityRecords.pullRequest(
      githubPullRequestNodeSchema.parse({
        ...pullRequestNode({ number: 1 }),
        author,
      }),
    );

  it('marks an author GraphQL reports as a Bot, though its login has no [bot] suffix', () => {
    expect(read({ login: 'bumpbot', __typename: 'Bot' })).toMatchObject({
      author: 'bumpbot',
      authorIsBot: true,
    });
  });

  it('marks a login ending in [bot] when no type came with it', () => {
    expect(read({ login: 'bumpbot[bot]' })).toMatchObject({
      authorIsBot: true,
    });
  });

  it('does not mark a person or a deleted account', () => {
    expect(read({ login: 'grace', __typename: 'User' })).toMatchObject({
      authorIsBot: false,
    });
    expect(read(null)).toMatchObject({ author: null, authorIsBot: false });
  });
});
