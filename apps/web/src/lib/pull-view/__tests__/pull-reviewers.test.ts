import { describe, expect, it } from 'vitest';
import type { PullDetails } from '#lib/api/pull-details/pull-details-contracts.ts';
import { PullReviewers } from '#lib/pull-view/pull-reviewers.ts';

const noDetails: PullDetails = {
  id: 'PR_1',
  connectionKind: 'owned',
  comments: [],
  reviews: [],
  reviewers: [],
  requestedReviewers: [],
  truncated: false,
};

const verdictAt = new Date('2026-11-27T09:00:00Z');

class Panel {
  static of(props: {
    details: Partial<PullDetails>;
    botVerdict?: ConstructorParameters<typeof PullReviewers>[0]['botVerdict'];
  }) {
    return new PullReviewers({
      details: { ...noDetails, ...props.details },
      botVerdict: props.botVerdict ?? null,
    }).list();
  }
}

describe('PullReviewers', () => {
  it('lists who is still asked, teams included, without those who already reviewed', () => {
    const reviewers = Panel.of({
      details: {
        requestedReviewers: [
          { kind: 'user', name: 'Ada' },
          { kind: 'user', name: 'linus' },
          { kind: 'team', name: 'acme-labs/platform' },
        ],
        reviewers: [{ login: 'ada', state: 'APPROVED', submittedAt: null }],
      },
    });

    expect(reviewers).toEqual([
      {
        name: 'linus',
        kind: 'person',
        stateLabel: null,
        tone: 'neutral',
        bot: false,
      },
      {
        name: 'acme-labs/platform',
        kind: 'team',
        stateLabel: null,
        tone: 'neutral',
        bot: false,
      },
      {
        name: 'ada',
        kind: 'person',
        stateLabel: 'Approved',
        tone: 'ok',
        bot: false,
      },
    ]);
  });
});

describe('PullReviewers bot', () => {
  it('marks the reviewer whose latest review is the feed’s bot verdict', () => {
    const reviewers = Panel.of({
      details: {
        reviewers: [
          { login: 'review-bot', state: 'COMMENTED', submittedAt: verdictAt },
          {
            login: 'grace',
            state: 'COMMENTED',
            submittedAt: new Date('2026-11-27T08:00:00Z'),
          },
        ],
      },
      botVerdict: { state: 'commented', submittedAt: verdictAt },
    });

    expect(reviewers.map((reviewer) => [reviewer.name, reviewer.bot])).toEqual([
      ['review-bot', true],
      ['grace', false],
    ]);
  });

  it('marks nobody as the bot when the feed stored no verdict', () => {
    const reviewers = Panel.of({
      details: {
        reviewers: [
          { login: 'review-bot', state: 'COMMENTED', submittedAt: verdictAt },
        ],
      },
    });

    expect(reviewers.map((reviewer) => reviewer.bot)).toEqual([false]);
  });
});
