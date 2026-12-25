import { describe, expect, it } from 'vitest';

import {
  adaId,
  GithubFeedFixtures,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import type { GithubRecords } from '#src/github-feed/contracts/github-records.ts';
import type { ConnectionRecords } from '#src/github-feed/repositories/github-records/github-record-reader.ts';
import { ActivityRecords } from '#src/github-feed/services/activity-records/activity-records.ts';
import { FeedView } from '#src/github-feed/services/github-feed-assembly/feed-view.ts';
import { WatchRules } from '#src/github-feed/services/watched-checks/__tests__/support/watch-rules.ts';
import { WatchedCheckPolicy } from '#src/github-feed/services/watched-checks/watched-check-policy.ts';

class Branches {
  static of(policy: WatchedCheckPolicy) {
    const view = new FeedView({
      policy,
      reviewBots: [],
      connection: Views.connection(
        ActivityRecords.from({
          activity: GithubFeedFixtures.activity(),
          viewerLogin: 'ada',
        }),
      ),
    });
    const [branch] = view.defaultBranches();
    return branch;
  }
}

describe('FeedView default branch watching', () => {
  it('watches nothing without rules or exceptions', () => {
    const branch = Branches.of(new WatchedCheckPolicy());

    expect(branch?.watchedState).toBe('none');
    expect(branch?.checks.every(({ watched }) => !watched)).toBe(true);
    expect(branch?.state).toBe('failure');
  });

  it('marks the checks a rule matches and rolls only those up', () => {
    const branch = Branches.of(
      new WatchedCheckPolicy({ rules: WatchRules.everywhere(['codecov/*']) }),
    );

    expect(branch?.state).toBe('failure');
    expect(branch?.watchedState).toBe('passing');
    expect(
      branch?.checks.map(({ name, watched, watchSource }) => ({
        name,
        watched,
        watchSource,
      })),
    ).toEqual([
      { name: 'build', watched: false, watchSource: null },
      { name: 'codecov/patch', watched: true, watchSource: 'rule' },
    ]);
  });

  it('is failing once a watched check fails', () => {
    const branch = Branches.of(
      new WatchedCheckPolicy({ rules: WatchRules.everywhere(['build']) }),
    );

    expect(branch?.watchedState).toBe('failing');
  });

  it('lets the repository watch what the rules skip and ignore what they match', () => {
    const branch = Branches.of(
      new WatchedCheckPolicy({
        rules: WatchRules.everywhere(['build']),
        overrides: [
          { repository: 'acme/app', checkName: 'build', mode: 'ignore' },
          { repository: 'acme/app', checkName: 'codecov/patch', mode: 'watch' },
        ],
      }),
    );

    expect(branch?.watchedState).toBe('passing');
    expect(branch?.checks.map(({ watchSource }) => watchSource)).toEqual([
      null,
      'repo',
    ]);
  });

  it('keeps another repository’s exceptions out of this one', () => {
    const branch = Branches.of(
      new WatchedCheckPolicy({
        overrides: [
          { repository: 'acme/other', checkName: 'build', mode: 'watch' },
        ],
      }),
    );

    expect(branch?.watchedState).toBe('none');
  });
});

class Views {
  static connection(records: GithubRecords): ConnectionRecords {
    return {
      connectionId: ownedId,
      kind: 'owned',
      accountLogin: 'acme',
      accountKind: 'organization',
      connectedBy: adaId,
      viewerLogin: 'ada',
      lastSyncedAt: '2026-11-26T12:00:00.000Z',
      lastError: null,
      truncated: false,
      defaultBranchNotice: null,
      records,
    };
  }

  static records() {
    return ActivityRecords.from({
      activity: GithubFeedFixtures.activity(),
      viewerLogin: 'ada',
    });
  }

  static of(props: {
    reviews?: GithubRecords['reviewBotReviews'];
    reviewBots?: string[];
  }) {
    return new FeedView({
      policy: new WatchedCheckPolicy(),
      reviewBots: props.reviewBots ?? ['acme-review-bot'],
      connection: Views.connection({
        ...Views.records(),
        reviewBotReviews: props.reviews ?? [],
      }),
    });
  }

  /** A review of pull request 1 by `reviewerLogin`, left on `headSha` at `hour` o'clock. */
  static review(props: {
    reviewerLogin: string;
    headSha: string;
    hour: number;
    state?: 'approved' | 'changes_requested';
  }): GithubRecords['reviewBotReviews'][number] {
    return {
      pullRequestNodeId: 'PR_1',
      reviewerLogin: props.reviewerLogin,
      headSha: props.headSha,
      state: props.state ?? 'changes_requested',
      submittedAt: `2026-11-26T${String(props.hour).padStart(2, '0')}:00:00.000Z`,
    };
  }

  static verdict(view: FeedView) {
    return view.pullRequest(Views.records().pullRequests[0]!).botReview;
  }
}

describe('FeedView pull request bot verdict of a listed bot', () => {
  it('is current when the review is on the head commit', () => {
    const view = Views.of({
      reviews: [
        Views.review({
          reviewerLogin: 'acme-review-bot',
          headSha: 'sha1',
          hour: 11,
        }),
      ],
    });

    expect(Views.verdict(view)).toEqual({
      state: 'changes_requested',
      submittedAt: '2026-11-26T11:00:00.000Z',
      current: true,
    });
  });

  it('is not current when the review is on an older push', () => {
    const view = Views.of({
      reviews: [
        Views.review({
          reviewerLogin: 'acme-review-bot',
          headSha: 'older',
          hour: 11,
        }),
      ],
    });

    expect(Views.verdict(view)?.current).toBe(false);
  });

  it('is none when no listed bot left a review', () => {
    expect(Views.verdict(Views.of({}))).toBeNull();
  });

  it.each([
    ['a bot that is not on the list', ['acme-review-bot'], 'other-review-bot'],
    ['any bot when the list is empty', [], 'acme-review-bot'],
  ])('is none for %s', (_name, reviewBots, reviewerLogin) => {
    const view = Views.of({
      reviewBots,
      reviews: [Views.review({ reviewerLogin, headSha: 'sha1', hour: 11 })],
    });

    expect(Views.verdict(view)).toBeNull();
  });
});

describe('FeedView pull request bot verdict of several listed bots', () => {
  const bots = ['acme-review-bot', 'octo-review-bot'];

  it('prefers a review on the head over a later one on an older head', () => {
    const view = Views.of({
      reviewBots: bots,
      reviews: [
        Views.review({
          reviewerLogin: 'acme-review-bot',
          headSha: 'sha1',
          hour: 9,
          state: 'approved',
        }),
        Views.review({
          reviewerLogin: 'octo-review-bot',
          headSha: 'older',
          hour: 11,
        }),
      ],
    });

    expect(Views.verdict(view)).toEqual({
      state: 'approved',
      submittedAt: '2026-11-26T09:00:00.000Z',
      current: true,
    });
  });

  it('takes the latest of the reviews on the head', () => {
    const view = Views.of({
      reviewBots: bots,
      reviews: [
        Views.review({
          reviewerLogin: 'acme-review-bot',
          headSha: 'sha1',
          hour: 9,
          state: 'approved',
        }),
        Views.review({
          reviewerLogin: 'octo-review-bot',
          headSha: 'sha1',
          hour: 11,
        }),
      ],
    });

    expect(Views.verdict(view)?.state).toBe('changes_requested');
  });
});

describe('FeedView pull request bot verdict of several bots on older heads', () => {
  const bots = ['acme-review-bot', 'octo-review-bot'];

  it('takes the latest review on older heads when none is on the head', () => {
    const view = Views.of({
      reviewBots: bots,
      reviews: [
        Views.review({
          reviewerLogin: 'acme-review-bot',
          headSha: 'older',
          hour: 9,
          state: 'approved',
        }),
        Views.review({
          reviewerLogin: 'octo-review-bot',
          headSha: 'oldest',
          hour: 11,
        }),
      ],
    });

    expect(Views.verdict(view)).toMatchObject({
      state: 'changes_requested',
      current: false,
    });
  });
});

describe('FeedView pull request size', () => {
  it('serves a bot author from the stored flag or, on an older row, the [bot] login', () => {
    const [pullRequest] = Views.records().pullRequests;
    const view = Views.of({});
    const flagged = { ...pullRequest!, author: 'bumpbot', authorIsBot: true };
    const suffixOnly = {
      ...pullRequest!,
      author: 'patchbot[bot]',
      authorIsBot: false,
    };
    const person = { ...pullRequest!, author: 'grace', authorIsBot: false };

    expect(view.pullRequest(flagged).authorIsBot).toBe(true);
    expect(view.pullRequest(suffixOnly).authorIsBot).toBe(true);
    expect(view.pullRequest(person).authorIsBot).toBe(false);
  });

  it('serves unreadable checks as such, apart from none', () => {
    const [, pullRequest] = Views.records().pullRequests;
    const served = (checksUnreadable: boolean) =>
      Views.of({}).pullRequest({ ...pullRequest!, checksUnreadable });

    expect(served(true)).toMatchObject({
      checks: null,
      checksUnreadable: true,
    });
    expect(served(false)).toMatchObject({
      checks: null,
      checksUnreadable: false,
    });
  });

  it('reports the size, or null when any part of it is unknown', () => {
    const [pullRequest] = Views.records().pullRequests;
    const view = Views.of({});
    const sized = {
      ...pullRequest!,
      additions: 5,
      deletions: 2,
      changedFiles: 1,
    };
    const partial = { ...sized, changedFiles: null };

    expect(view.pullRequest(sized).size).toEqual({
      additions: 5,
      deletions: 2,
      changedFiles: 1,
    });
    expect(view.pullRequest(partial).size).toBeNull();
    expect(view.pullRequest(pullRequest!).size).toBeNull();
  });
});
