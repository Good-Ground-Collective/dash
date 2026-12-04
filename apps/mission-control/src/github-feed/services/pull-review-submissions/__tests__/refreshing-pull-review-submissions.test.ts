import { describe, expect, it } from 'vitest';

import {
  adaId,
  graceId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { connectionId } from '#src/github-feed/__tests__/support/pull-reviews/pull-review-state-setup.ts';
import { PullReviewSubmissionsSetup } from '#src/github-feed/__tests__/support/pull-reviews/pull-review-submissions-setup.ts';
import type {
  PostedPullReview,
  PullReviewInput,
} from '#src/github-feed/contracts/pull-reviews/pull-review-request.ts';
import { ReviewOutcomeUnknownError } from '#src/github-feed/services/pull-review-submissions/pull-review-submission-errors.ts';
import type { PullReviewSubmissions } from '#src/github-feed/services/pull-review-submissions/pull-review-submissions.ts';
import { RefreshingPullReviewSubmissions } from '#src/github-feed/services/pull-review-submissions/refreshing-pull-review-submissions.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';

class Fixture {
  readonly forgotten: string[] = [];
  readonly reconciled: string[] = [];
  readonly published: LiveEvent[] = [];
  reconcileFailure: Error | null = null;
  publishFailure: Error | null = null;
  posted: PostedPullReview = Fixture.review();
  rejection: Error | null = null;
  readonly service: RefreshingPullReviewSubmissions;

  constructor() {
    const liveEvents: LiveEvents = {
      publish: (event) => {
        if (this.publishFailure !== null) {
          throw this.publishFailure;
        }
        this.published.push(event);
      },
      subscribe: () => () => undefined,
    };
    const inner: PullReviewSubmissions = {
      submit: async () => {
        await Promise.resolve();
        if (this.rejection !== null) {
          throw this.rejection;
        }
        return this.posted;
      },
    };
    this.service = new RefreshingPullReviewSubmissions({
      inner,
      cache: {
        forget: (props) => {
          this.forgotten.push(props.id);
        },
      },
      reconcile: {
        owned: async (id) => this.reconcile(`owned:${id}`),
        guest: async (id) => this.reconcile(`guest:${id}`),
      },
      liveEvents,
    });
  }

  private async reconcile(entry: string): Promise<void> {
    await Promise.resolve();
    if (this.reconcileFailure !== null) {
      throw this.reconcileFailure;
    }
    this.reconciled.push(entry);
  }

  static input(overrides: Partial<PullReviewInput> = {}): PullReviewInput {
    return PullReviewSubmissionsSetup.input(overrides);
  }

  static review(overrides: Partial<PostedPullReview> = {}): PostedPullReview {
    return {
      connectionId,
      connectionKind: 'owned',
      replayed: false,
      submissionId: '20000000-0000-4000-8000-000000000001',
      event: 'APPROVE',
      state: 'APPROVED',
      url: 'https://github.com/acme-labs/app/pull/7#pullrequestreview-99',
      submittedAt: '2026-12-03T12:00:05.000Z',
      postedAs: 'ada-example',
      ...overrides,
    };
  }
}

describe('RefreshingPullReviewSubmissions after a fresh review', () => {
  it('forgets the details, reads the owned connection and tells the person', async () => {
    const fixture = new Fixture();

    const posted = await fixture.service.submit(Fixture.input());

    expect(posted).toBe(fixture.posted);
    expect(fixture.forgotten).toEqual(['PR_7']);
    expect(fixture.reconciled).toEqual([`owned:${connectionId}`]);
    expect(fixture.published).toMatchObject([
      {
        type: 'github.pull-request.reviewed',
        audience: { kind: 'person', userId: adaId },
        data: { pullRequestId: 'PR_7', event: 'APPROVE' },
      },
    ]);
  });

  it('reads a guest connection through the guest workflow', async () => {
    const fixture = new Fixture();
    fixture.posted = Fixture.review({ connectionKind: 'guest' });

    await fixture.service.submit(Fixture.input());

    expect(fixture.reconciled).toEqual([`guest:${connectionId}`]);
  });

  it('tells only the person who reviewed', async () => {
    const fixture = new Fixture();

    await fixture.service.submit(Fixture.input({ userId: graceId }));

    expect(fixture.published).toMatchObject([
      { audience: { kind: 'person', userId: graceId } },
    ]);
  });

  it('still answers when the reconcile request and the publish fail', async () => {
    const fixture = new Fixture();
    fixture.reconcileFailure = new Error('queue down');
    fixture.publishFailure = new Error('bus down');

    await expect(fixture.service.submit(Fixture.input())).resolves.toBe(
      fixture.posted,
    );
    expect(fixture.forgotten).toEqual(['PR_7']);
  });

  it('skips the reconcile for a review whose connection is gone', async () => {
    const fixture = new Fixture();
    fixture.posted = Fixture.review({ connectionId: null });

    await fixture.service.submit(Fixture.input());

    expect(fixture.reconciled).toEqual([]);
    expect(fixture.published).toHaveLength(1);
  });
});

describe('RefreshingPullReviewSubmissions when nothing new was posted', () => {
  it('changes and publishes nothing for a replayed key', async () => {
    const fixture = new Fixture();
    fixture.posted = Fixture.review({ replayed: true });

    await expect(fixture.service.submit(Fixture.input())).resolves.toBe(
      fixture.posted,
    );

    expect(fixture.forgotten).toEqual([]);
    expect(fixture.reconciled).toEqual([]);
    expect(fixture.published).toEqual([]);
  });

  it('passes a rejection through without refreshing', async () => {
    const fixture = new Fixture();
    fixture.rejection = new Error('refused');

    await expect(fixture.service.submit(Fixture.input())).rejects.toThrow(
      'refused',
    );

    expect(fixture.forgotten).toEqual([]);
    expect(fixture.published).toEqual([]);
  });

  it('forgets the cached details when the outcome is unknown, and rethrows', async () => {
    const fixture = new Fixture();
    const unknown = new ReviewOutcomeUnknownError();
    fixture.rejection = unknown;

    await expect(fixture.service.submit(Fixture.input())).rejects.toBe(unknown);

    expect(fixture.forgotten).toEqual(['PR_7']);
    expect(fixture.reconciled).toEqual([]);
    expect(fixture.published).toEqual([]);
  });
});
