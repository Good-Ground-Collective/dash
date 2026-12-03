import { describe, expect, it } from 'vitest';

import {
  GithubFeedFixtures,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import type { GithubRecords } from '#src/github-feed/contracts/github-records.ts';
import { ActivityRecords } from '#src/github-feed/services/activity-records/activity-records.ts';
import { FeedView } from '#src/github-feed/services/github-feed-assembly/feed-view.ts';
import { WatchRules } from '#src/github-feed/services/watched-checks/__tests__/support/watch-rules.ts';
import { WatchedCheckPolicy } from '#src/github-feed/services/watched-checks/watched-check-policy.ts';

class Branches {
  static of(policy: WatchedCheckPolicy) {
    const view = new FeedView({
      policy,
      connection: {
        connectionId: ownedId,
        kind: 'owned',
        accountLogin: 'acme',
        accountKind: 'organization',
        viewerLogin: 'ada',
        lastSyncedAt: '2026-11-26T12:00:00.000Z',
        lastError: null,
        truncated: false,
        records: ActivityRecords.from({
          reviewBotLogin: 'ggc-flight-rules-review',
          activity: GithubFeedFixtures.activity(),
          viewerLogin: 'ada',
        }),
      },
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
  static records() {
    return ActivityRecords.from({
      reviewBotLogin: 'ggc-flight-rules-review',
      activity: GithubFeedFixtures.activity(),
      viewerLogin: 'ada',
    });
  }

  static of(overrides: Partial<GithubRecords>) {
    return new FeedView({
      policy: new WatchedCheckPolicy(),
      connection: {
        connectionId: ownedId,
        kind: 'owned',
        accountLogin: 'acme',
        accountKind: 'organization',
        viewerLogin: 'ada',
        lastSyncedAt: '2026-11-26T12:00:00.000Z',
        lastError: null,
        truncated: false,
        records: { ...Views.records(), ...overrides },
      },
    });
  }

  static botReviewOn(headSha: string): GithubRecords['reviewBotReviews'] {
    return [
      {
        pullRequestNodeId: 'PR_1',
        headSha,
        state: 'changes_requested',
        submittedAt: '2026-11-26T11:00:00.000Z',
      },
    ];
  }
}

describe('FeedView pull request review bot verdict and size', () => {
  const [pullRequest] = Views.records().pullRequests;

  it('reports the bot review as current when it is on the head commit', () => {
    const view = Views.of({ reviewBotReviews: Views.botReviewOn('sha1') });

    expect(view.pullRequest(pullRequest!).botReview).toEqual({
      state: 'changes_requested',
      submittedAt: '2026-11-26T11:00:00.000Z',
      current: true,
    });
  });

  it('reports the bot review as not current when it is on an older push', () => {
    const view = Views.of({ reviewBotReviews: Views.botReviewOn('older') });

    expect(view.pullRequest(pullRequest!).botReview?.current).toBe(false);
  });

  it('has no bot review when the bot left none', () => {
    expect(Views.of({}).pullRequest(pullRequest!).botReview).toBeNull();
  });

  it('serves a bot author from the stored flag or, on an older row, the [bot] login', () => {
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

  it('reports the size, or null when any part of it is unknown', () => {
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
