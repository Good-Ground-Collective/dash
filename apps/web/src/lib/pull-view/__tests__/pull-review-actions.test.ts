import { describe, expect, it } from 'vitest';
import type { PullReviewStateData } from '#lib/api/pull-reviews/pull-review-contracts.ts';
import { SampleFeed } from '#lib/github-feed/__tests__/support/sample-feed.ts';
import { PullReviewActions } from '#lib/pull-view/pull-review-actions.ts';
import { PullView } from '#lib/pull-view/pull-view.ts';

const allowed = { allowed: true, reason: null };

class Reviews {
  static view(): PullView {
    return new PullView({
      found: {
        source: 'review',
        pull: SampleFeed.pull({
          number: 405,
          headSha: 'abc123',
        }),
      },
      now: new Date('2026-12-04T12:00:00Z'),
      live: { status: 'failed', message: 'not read' },
      linkedTickets: [],
    });
  }

  static state(
    overrides: Partial<PullReviewStateData> = {},
  ): PullReviewStateData {
    return {
      pullRequestId: 'PR_1',
      connectionKind: 'owned',
      postsAs: 'ada-example',
      headSha: 'abc123',
      actions: { approve: allowed, requestChanges: allowed, comment: allowed },
      ...overrides,
    };
  }

  static actions(review: PullReviewStateData | null): PullReviewActions {
    return new PullReviewActions({ view: Reviews.view(), review });
  }
}

describe('PullReviewActions', () => {
  it('offers Approve, Request changes and Comment, the last two needing a body', () => {
    const { actions } = Reviews.actions(Reviews.state());

    expect(actions).toEqual([
      {
        kind: 'approve',
        event: 'APPROVE',
        label: 'Approve',
        confirmTitle: 'Approve acme-labs/api #405?',
        enabled: true,
        reason: null,
        bodyRequired: false,
      },
      {
        kind: 'request-changes',
        event: 'REQUEST_CHANGES',
        label: 'Request changes',
        confirmTitle: 'Request changes on acme-labs/api #405?',
        enabled: true,
        reason: null,
        bodyRequired: true,
      },
      {
        kind: 'comment',
        event: 'COMMENT',
        label: 'Comment',
        confirmTitle: 'Comment on acme-labs/api #405?',
        enabled: true,
        reason: null,
        bodyRequired: true,
      },
    ]);
  });

  it('words the confirm step with the pull request and the login it posts as', () => {
    const reviews = Reviews.actions(Reviews.state());

    expect(reviews.actions.map((action) => action.confirmTitle)).toEqual([
      'Approve acme-labs/api #405?',
      'Request changes on acme-labs/api #405?',
      'Comment on acme-labs/api #405?',
    ]);
    expect(reviews.postsAs).toBe(
      'Posts as @ada-example. GitHub shows it as yours, with no Dash badge.',
    );
  });
});

describe('PullReviewActions lookup', () => {
  it('finds the action of a kind', () => {
    const action = Reviews.actions(Reviews.state()).action('comment');

    expect(action.label).toBe('Comment');
    expect(action.confirmTitle).toBe('Comment on acme-labs/api #405?');
  });
});

describe('PullReviewActions when reviewing is unavailable', () => {
  it('says nothing about who it posts as when the login is unknown', () => {
    expect(
      Reviews.actions(Reviews.state({ postsAs: null })).postsAs,
    ).toBeNull();
    expect(Reviews.actions(null).postsAs).toBeNull();
  });

  it('disables every action when the review state could not be read', () => {
    const { actions } = Reviews.actions(null);

    expect(actions.map((action) => action.enabled)).toEqual([
      false,
      false,
      false,
    ]);
    expect(new Set(actions.map((action) => action.reason))).toEqual(
      new Set([
        'Dash couldn’t check whether you can review this pull request. Open it in GitHub to review.',
      ]),
    );
  });

  it('disables an action with Mission Control’s message, leaving the others on', () => {
    const { actions } = Reviews.actions(
      Reviews.state({
        actions: {
          approve: {
            allowed: false,
            reason: {
              code: 'own-pull-request',
              message: 'You can’t approve your own pull request.',
            },
          },
          requestChanges: allowed,
          comment: allowed,
        },
      }),
    );

    expect(actions[0]).toMatchObject({
      enabled: false,
      reason: 'You can’t approve your own pull request.',
    });
    expect(actions[1]?.enabled).toBe(true);
    expect(actions[2]?.enabled).toBe(true);
  });

  it('disables every action while the stored feed shows a different head', () => {
    const { actions } = Reviews.actions(Reviews.state({ headSha: 'moved99' }));

    expect(actions.every((action) => !action.enabled)).toBe(true);
    expect(actions.map((action) => action.reason)).toEqual([
      'This pull request has new commits Dash hasn’t loaded yet. Reload to review the latest.',
      'This pull request has new commits Dash hasn’t loaded yet. Reload to review the latest.',
      'This pull request has new commits Dash hasn’t loaded yet. Reload to review the latest.',
    ]);
  });
});
