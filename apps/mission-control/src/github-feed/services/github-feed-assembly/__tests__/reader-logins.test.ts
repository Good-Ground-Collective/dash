import { describe, expect, it } from 'vitest';

import {
  adaId,
  graceId,
  guestId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { PersonalFeed } from '#src/github-feed/services/github-feed-assembly/__tests__/support/personal-feed.ts';
import { SharedConnection } from '#src/github-feed/services/github-feed-assembly/__tests__/support/shared-connection.ts';
import { GithubFeedAssembly } from '#src/github-feed/services/github-feed-assembly/github-feed-assembly.ts';

const asAda = { readerUserId: adaId, readerLogin: 'ada' };
const asMember = { readerUserId: graceId, readerLogin: 'grace' };
const nothing = {
  reviewRequests: [],
  myPullRequests: [],
  recentMerges: [],
  assignedIssues: [],
};

describe('GithubFeedAssembly readers of one shared connection', () => {
  it('gives its owner only their own work, a team request among it', () => {
    const feed = GithubFeedAssembly.assemble([SharedConnection.read()], asAda);

    expect(PersonalFeed.of(feed)).toEqual({
      reviewRequests: ['PR_1'],
      myPullRequests: ['PR_2'],
      recentMerges: ['PR_3'],
      assignedIssues: ['I_5'],
    });
  });

  it('gives another member only their own, matching the login in any case', () => {
    const feed = GithubFeedAssembly.assemble([SharedConnection.read()], {
      ...asMember,
      readerLogin: 'GRACE',
    });

    expect(PersonalFeed.of(feed)).toEqual({
      reviewRequests: ['PR_2'],
      myPullRequests: ['PR_7'],
      recentMerges: ['PR_4'],
      assignedIssues: ['I_6'],
    });
  });

  it('gives a reader with no linked login nothing, work with no author included', () => {
    const feed = GithubFeedAssembly.assemble([SharedConnection.read()], {
      readerUserId: adaId,
      readerLogin: null,
    });

    expect(PersonalFeed.of(feed)).toEqual(nothing);
  });

  it('does not read a team reviewer as the person of the same name', () => {
    const feed = GithubFeedAssembly.assemble([SharedConnection.read()], {
      ...asMember,
      readerLogin: 'platform',
    });

    expect(PersonalFeed.of(feed)).toEqual(nothing);
  });
});

const adasAndGraces = {
  reviewRequests: ['PR_1', 'PR_2'],
  myPullRequests: ['PR_2', 'PR_7'],
  recentMerges: ['PR_3', 'PR_4'],
  assignedIssues: ['I_5', 'I_6'],
};

const gracesOwn = {
  reviewRequests: ['PR_1', 'PR_2'],
  myPullRequests: ['PR_7'],
  recentMerges: ['PR_4'],
  assignedIssues: ['I_6'],
};

describe('GithubFeedAssembly the reader’s own guest connection', () => {
  it('reads a token login that is the linked login as one person, in any case', () => {
    const feed = GithubFeedAssembly.assemble(
      [SharedConnection.gracesGuest({ viewerLogin: 'GRACE' })],
      asMember,
    );

    expect(PersonalFeed.of(feed)).toEqual(gracesOwn);
  });

  it('counts the work of the token login beside the linked one', () => {
    const feed = GithubFeedAssembly.assemble(
      [SharedConnection.gracesGuest()],
      asMember,
    );

    expect(PersonalFeed.of(feed)).toEqual(adasAndGraces);
  });

  it('counts its token login, on it alone, for a reader with no linked account', () => {
    const feed = GithubFeedAssembly.assemble(
      [
        SharedConnection.gracesGuest(),
        SharedConnection.read({ connectedBy: graceId }),
      ],
      { ...asMember, readerLogin: null },
    );

    expect(PersonalFeed.of(feed)).toEqual({
      reviewRequests: ['PR_1'],
      myPullRequests: ['PR_2'],
      recentMerges: ['PR_3'],
      assignedIssues: ['I_5'],
    });
    expect(feed.myPullRequests[0]?.connectionIds).toEqual([guestId]);
  });

  it('gives a reader with no linked account nothing when the token login is unknown', () => {
    const feed = GithubFeedAssembly.assemble(
      [SharedConnection.gracesGuest({ viewerLogin: null })],
      { ...asMember, readerLogin: null },
    );

    expect(PersonalFeed.of(feed)).toEqual(nothing);
  });

  it.each([['hopper'], [null]])(
    'never counts its token login for a colleague linked as %s',
    (readerLogin) => {
      const feed = GithubFeedAssembly.assemble(
        [SharedConnection.gracesGuest()],
        { readerUserId: adaId, readerLogin },
      );

      expect(PersonalFeed.of(feed)).toEqual(nothing);
    },
  );
});
