import type { ActivityPullRequest } from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import { GithubFeedFixtures } from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { ReviewBotReviews } from '#src/github-feed/services/review-bot-reviews/review-bot-reviews.ts';

const botLogin = 'ggc-flight-rules-review';
const review = {
  login: botLogin,
  state: 'APPROVED',
  commitSha: 'sha1',
  submittedAt: '2026-11-26T11:00:00Z',
} as const;

class Reviewed {
  static by(latestReviews: ActivityPullRequest['latestReviews']) {
    return ReviewBotReviews.of({
      pullRequest: GithubFeedFixtures.pullRequest({ number: 1, latestReviews }),
      reviewBotLogin: botLogin,
    });
  }
}

describe('ReviewBotReviews', () => {
  it.each([botLogin, `${botLogin}[bot]`, 'GGC-Flight-Rules-Review[bot]'])(
    'picks the bot’s review out of the reviewers by its login %s',
    (login) => {
      const records = Reviewed.by([
        { ...review, login: 'grace', state: 'CHANGES_REQUESTED' },
        { ...review, login },
      ]);

      expect(records).toEqual([
        {
          pullRequestNodeId: 'PR_1',
          headSha: 'sha1',
          state: 'approved',
          submittedAt: '2026-11-26T11:00:00.000Z',
        },
      ]);
    },
  );

  it.each([
    ['approved', 'APPROVED'],
    ['changes_requested', 'CHANGES_REQUESTED'],
    ['commented', 'COMMENTED'],
  ] as const)('reports a %s review', (state, providerState) => {
    expect(Reviewed.by([{ ...review, state: providerState }])[0]?.state).toBe(
      state,
    );
  });

  it('ignores reviewers other than the bot', () => {
    expect(Reviewed.by([{ ...review, login: 'grace' }])).toEqual([]);
  });

  it('has nothing when no one has reviewed', () => {
    expect(Reviewed.by([])).toEqual([]);
  });

  it('skips a bot review that was dismissed', () => {
    expect(Reviewed.by([{ ...review, state: 'DISMISSED' }])).toEqual([]);
  });

  it('skips a bot review whose commit the provider no longer has', () => {
    expect(Reviewed.by([{ ...review, commitSha: null }])).toEqual([]);
  });
});
