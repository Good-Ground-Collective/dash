import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { describe, expect, it } from 'vitest';

import { adaId } from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { ReviewSnoozeInPastError } from '#src/github-feed/errors.ts';
import { InMemoryReviewSnoozes } from '#src/github-feed/repositories/review-snoozes/__tests__/support/in-memory-review-snoozes.ts';
import { PublishingReviewSnoozes } from '#src/github-feed/services/review-snoozes/review-snoozes.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';

const now = new Date('2026-12-01T12:00:00.000Z');
const later = new Date('2026-12-01T14:00:00.000Z');

class Fixture {
  readonly snoozes = new InMemoryReviewSnoozes();
  readonly published: LiveEvent[] = [];
  readonly service: PublishingReviewSnoozes;

  constructor() {
    const liveEvents = new InProcessLiveEvents();
    liveEvents.subscribe((event) => this.published.push(event));
    this.service = new PublishingReviewSnoozes({
      snoozes: this.snoozes,
      liveEvents,
      now: () => now,
    });
  }
}

describe('PublishingReviewSnoozes', () => {
  it('stores a snooze that ends after the clock and publishes it', async () => {
    const fixture = new Fixture();

    const result = await fixture.service.snooze({
      userId: adaId,
      workspaceId: foundingWorkspaceId,
      pullRequestId: 'PR_1',
      headSha: 'sha1',
      until: later,
    });

    expect(result).toEqual({
      pullRequestId: 'PR_1',
      snoozedUntil: later.toISOString(),
    });
    expect(
      await fixture.snoozes.activeFor({ userId: adaId, now }),
    ).toHaveLength(1);
    expect(fixture.published).toHaveLength(1);
  });

  it('stores the snooze of someone acting in no workspace and publishes nothing', async () => {
    const fixture = new Fixture();

    await fixture.service.snooze({
      userId: adaId,
      workspaceId: null,
      pullRequestId: 'PR_1',
      headSha: 'sha1',
      until: later,
    });

    expect(
      await fixture.snoozes.activeFor({ userId: adaId, now }),
    ).toHaveLength(1);
    expect(fixture.published).toEqual([]);
  });

  it('refuses an end at or before the clock', async () => {
    const fixture = new Fixture();

    await expect(
      fixture.service.snooze({
        userId: adaId,
        workspaceId: foundingWorkspaceId,
        pullRequestId: 'PR_1',
        headSha: 'sha1',
        until: now,
      }),
    ).rejects.toBeInstanceOf(ReviewSnoozeInPastError);
    expect(fixture.published).toEqual([]);
  });
});
