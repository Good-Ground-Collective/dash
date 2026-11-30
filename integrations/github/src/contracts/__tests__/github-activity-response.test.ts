import { describe, expect, it } from 'vitest';

import { ActivityNodes } from '#src/__tests__/support/activity-nodes.ts';
import { GithubActivityRecords } from '#src/contracts/github-activity-records.ts';
import { githubPullRequestNodeSchema } from '#src/contracts/github-activity-response.ts';

const { pullRequestNode } = ActivityNodes;

type PullRequestAuthor = { login: string; avatarUrl?: string } | null;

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
