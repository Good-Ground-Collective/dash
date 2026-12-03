import type { ActivityPullRequest } from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import { GithubFeedFixtures } from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { ReviewBotReviews } from '#src/github-feed/services/review-bot-reviews/review-bot-reviews.ts';

const review = {
  login: 'acme-review-bot',
  bot: true,
  state: 'APPROVED',
  commitSha: 'sha1',
  submittedAt: '2026-11-26T11:00:00Z',
} as const;

class Reviewed {
  static by(latestReviews: ActivityPullRequest['latestReviews']) {
    return ReviewBotReviews.of({
      pullRequest: GithubFeedFixtures.pullRequest({ number: 1, latestReviews }),
    });
  }
}

describe('ReviewBotReviews', () => {
  it('keeps the review of every bot reviewer, each under its normalised login', () => {
    const records = Reviewed.by([
      review,
      { ...review, login: 'Octo-Review-Bot[bot]', state: 'CHANGES_REQUESTED' },
    ]);

    expect(records).toEqual([
      {
        pullRequestNodeId: 'PR_1',
        reviewerLogin: 'acme-review-bot',
        headSha: 'sha1',
        state: 'approved',
        submittedAt: '2026-11-26T11:00:00.000Z',
      },
      {
        pullRequestNodeId: 'PR_1',
        reviewerLogin: 'octo-review-bot',
        headSha: 'sha1',
        state: 'changes_requested',
        submittedAt: '2026-11-26T11:00:00.000Z',
      },
    ]);
  });

  it.each([
    ['approved', 'APPROVED'],
    ['changes_requested', 'CHANGES_REQUESTED'],
    ['commented', 'COMMENTED'],
  ] as const)('reports a %s review', (state, providerState) => {
    expect(Reviewed.by([{ ...review, state: providerState }])[0]?.state).toBe(
      state,
    );
  });

  it('does not store a review by a person, whatever their login', () => {
    expect(
      Reviewed.by([{ ...review, login: 'acme-review-bot', bot: false }]),
    ).toEqual([]);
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
