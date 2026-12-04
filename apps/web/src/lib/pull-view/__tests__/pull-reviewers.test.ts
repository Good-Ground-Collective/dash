import { describe, expect, it } from 'vitest';
import type {
  PullDetails,
  PullReviewState,
} from '#lib/api/pull-details/pull-details-contracts.ts';
import { PullReviewers } from '#lib/pull-view/pull-reviewers.ts';

const noDetails: PullDetails = {
  id: 'PR_1',
  connectionKind: 'owned',
  description: { body: '', bodyHtml: '' },
  comments: [],
  reviews: [],
  reviewers: [],
  requestedReviewers: [],
  closingIssues: [],
  ticketLinks: { links: [], hasRules: false },
  truncated: false,
};

const verdictAt = new Date('2026-11-27T09:00:00Z');

class Reviewers {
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

class Reviews {
  static person(props: {
    name: string;
    stateLabel: string | null;
    tone: 'ok' | 'warn' | 'neutral';
  }) {
    return { ...props, kind: 'person', bot: false };
  }

  static by(props: {
    login: string;
    state: PullReviewState;
    at: string | null;
  }) {
    return {
      author: { login: props.login, avatarUrl: null },
      state: props.state,
      body: '',
      bodyHtml: '',
      submittedAt: props.at === null ? null : new Date(props.at),
      url: `https://github.com/acme/web/pull/1#review-${props.login}-${props.at ?? 'none'}`,
    };
  }
}

describe('PullReviewers', () => {
  it('lists who is asked, teams included, then who reviewed', () => {
    const reviewers = Reviewers.of({
      details: {
        requestedReviewers: [
          { kind: 'user', name: 'linus' },
          { kind: 'team', name: 'acme-labs/platform' },
        ],
        reviewers: [{ login: 'grace', state: 'APPROVED', submittedAt: null }],
      },
    });

    expect(reviewers).toEqual([
      Reviews.person({ name: 'linus', stateLabel: null, tone: 'neutral' }),
      {
        name: 'acme-labs/platform',
        kind: 'team',
        stateLabel: null,
        tone: 'neutral',
        bot: false,
      },
      Reviews.person({ name: 'grace', stateLabel: 'Approved', tone: 'ok' }),
    ]);
  });

  it('lists someone asked again as requested and by their earlier review', () => {
    const reviewers = Reviewers.of({
      details: {
        requestedReviewers: [{ kind: 'user', name: 'Ada' }],
        reviewers: [{ login: 'ada', state: 'APPROVED', submittedAt: null }],
      },
    });

    expect(reviewers).toEqual([
      Reviews.person({ name: 'Ada', stateLabel: null, tone: 'neutral' }),
      Reviews.person({ name: 'ada', stateLabel: 'Approved', tone: 'ok' }),
    ]);
  });
});

describe('PullReviewers commenters', () => {
  it('lists a person whose only review is a comment, by their latest', () => {
    const reviewers = Reviewers.of({
      details: {
        reviews: [
          Reviews.by({
            login: 'Grace',
            state: 'DISMISSED',
            at: '2026-11-27T08:00:00Z',
          }),
          Reviews.by({
            login: 'grace',
            state: 'COMMENTED',
            at: '2026-11-27T09:00:00Z',
          }),
        ],
      },
    });

    expect(reviewers).toEqual([
      Reviews.person({
        name: 'grace',
        stateLabel: 'Commented',
        tone: 'neutral',
      }),
    ]);
  });
});

describe('PullReviewers bot', () => {
  it('marks the reviewer whose latest review is the feed’s bot verdict', () => {
    const reviewers = Reviewers.of({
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

  it('marks a bot whose comment is among the reviews, not the reviewers', () => {
    const reviewers = Reviewers.of({
      details: {
        reviews: [
          Reviews.by({
            login: 'review-bot',
            state: 'COMMENTED',
            at: verdictAt.toISOString(),
          }),
        ],
      },
      botVerdict: { state: 'commented', submittedAt: verdictAt },
    });

    expect(reviewers.map((reviewer) => [reviewer.name, reviewer.bot])).toEqual([
      ['review-bot', true],
    ]);
  });

  it('marks nobody as the bot when the feed stored no verdict', () => {
    const reviewers = Reviewers.of({
      details: {
        reviewers: [
          { login: 'review-bot', state: 'COMMENTED', submittedAt: verdictAt },
        ],
      },
    });

    expect(reviewers.map((reviewer) => reviewer.bot)).toEqual([false]);
  });
});
