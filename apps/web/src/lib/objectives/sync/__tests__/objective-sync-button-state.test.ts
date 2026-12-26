import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ObjectiveSyncButtonState,
  objectiveSyncWaitMilliseconds,
} from '#lib/objectives/sync/objective-sync-button-state.ts';
import type { ObjectiveSyncFinished } from '#lib/objectives/objectives-live-events.ts';

const now = new Date('2026-12-25T10:00:00Z');
/** Moments after `now`, and the finish events that arrive around it. */
class Moments {
  static later(seconds: number): Date {
    return new Date(now.getTime() + seconds * 1000);
  }

  static finished(
    status: ObjectiveSyncFinished['status'],
    message: string | null = null,
  ): ObjectiveSyncFinished {
    return { connectionId: 'c-acme', status, message, finishedAt: now };
  }
}

let clockReadCount = 0;
/** A clock that has moved a millisecond on every time it is read. */
class TickingDate extends Date {
  constructor(value?: number | Date) {
    super(value ?? Moments.later((clockReadCount + 1) / 1000));
    if (value === undefined) clockReadCount += 1;
  }
}

const sixMinutesAgo = Moments.later(-360);
const objectiveId = 'E_passkeys';
const page = {
  now,
  lastSyncedAt: sixMinutesAgo,
  lastError: null,
  objectiveId,
};
const press = { now, objectiveId };
const accepted = { message: null, retryAfterSeconds: null };

const syncing = new ObjectiveSyncButtonState()
  .pressed(press)
  .answered(accepted, now);

describe('ObjectiveSyncButtonState', () => {
  it('words the last read and offers Sync now while idle', () => {
    expect(new ObjectiveSyncButtonState().view(page)).toEqual({
      synced: 'Synced 6 minutes ago',
      button: 'Sync now',
      disabled: false,
      notice: null,
    });
  });

  it('shows the connection’s last error while idle', () => {
    const view = new ObjectiveSyncButtonState().view({
      ...page,
      lastSyncedAt: null,
      lastError: 'The token expired.',
    });

    expect(view.synced).toBe('Not synced yet');
    expect(view.notice).toEqual({
      text: 'The token expired.',
      tone: 'failed',
      source: 'stored',
    });
  });

  it('waits two minutes for the finish event', () => {
    expect(syncing.view(page)).toMatchObject({
      button: 'Syncing…',
      disabled: true,
    });
    expect(syncing.waitingUntil).toEqual(
      new Date(now.getTime() + objectiveSyncWaitMilliseconds),
    );
    expect(syncing.timedOut().waitingUntil).toBeNull();
    expect(
      syncing.timedOut().view({ ...page, now: Moments.later(120) }),
    ).toMatchObject({
      synced: 'Synced 8 minutes ago',
      button: 'Sync now',
      disabled: false,
    });
  });
});

describe('ObjectiveSyncButtonState when the action answers late', () => {
  it('runs the cooldown 60 seconds from the press, not from the answer', () => {
    const answeredLate = new ObjectiveSyncButtonState()
      .pressed(press)
      .answered(accepted, Moments.later(20));

    expect(
      answeredLate.view({ ...page, now: Moments.later(59) }).disabled,
    ).toBe(true);
    expect(
      answeredLate.finished(Moments.finished('synced')).view({
        ...page,
        now: Moments.later(60),
      }).disabled,
    ).toBe(false);
  });

  it('leaves Sync now on when the answer lands after the wait gave up', () => {
    const answeredAfterTimeout = new ObjectiveSyncButtonState()
      .pressed(press)
      .timedOut()
      .answered(accepted, Moments.later(125));

    expect(
      answeredAfterTimeout.view({ ...page, now: Moments.later(125) }),
    ).toMatchObject({ button: 'Sync now', disabled: false });
    expect(answeredAfterTimeout.waitingUntil).toBeNull();
  });

  it('counts from the answer when the post was made without a press', () => {
    const unscripted = new ObjectiveSyncButtonState().answered(accepted, now);

    expect(unscripted.view({ ...page, now: Moments.later(59) }).disabled).toBe(
      true,
    );
    expect(unscripted.view({ ...page, now: Moments.later(60) }).disabled).toBe(
      false,
    );
  });
});

describe('ObjectiveSyncButtonState once a read ends', () => {
  it.each(['synced', 'stale'] as const)(
    'says just synced after a %s read and stays off for the cooldown',
    (status) => {
      const done = syncing.finished(Moments.finished(status));

      expect(done.view(page)).toMatchObject({
        synced: 'Synced just now',
        button: 'Sync now',
        disabled: true,
        notice: null,
      });
      expect(done.view({ ...page, now: Moments.later(60) }).disabled).toBe(
        false,
      );
    },
  );

  it.each([
    ['skipped', 'held'],
    ['failed', 'failed'],
  ] as const)('says why a %s read did not happen', (status, tone) => {
    const view = syncing.finished(Moments.finished(status, 'Why.')).view(page);

    expect(view.synced).toBe('Synced 6 minutes ago');
    expect(view.notice).toEqual({ text: 'Why.', tone, source: 'press' });
  });

  it('keeps the outcome when the action answers after the event', () => {
    const view = new ObjectiveSyncButtonState()
      .pressed(press)
      .finished(Moments.finished('failed', 'Why.'))
      .answered(accepted, now)
      .view(page);

    expect(view).toMatchObject({
      button: 'Sync now',
      disabled: true,
      notice: { text: 'Why.' },
    });
  });

  it('drops a shown outcome when another read ends', () => {
    const view = syncing
      .finished(Moments.finished('skipped', 'Paused.'))
      .finished(Moments.finished('synced'))
      .view(page);

    expect(view.notice).toBeNull();
  });
});

describe('ObjectiveSyncButtonState when Mission Control refuses', () => {
  it('counts a refused cooldown down and then offers Sync now again', () => {
    const turnedAway = new ObjectiveSyncButtonState()
      .pressed(press)
      .answered({ message: 'x', retryAfterSeconds: 42 }, now);

    expect(turnedAway.view(page)).toMatchObject({
      disabled: true,
      notice: { text: 'Try again in 42 s', tone: 'held', source: 'cooldown' },
    });
    expect(
      turnedAway.view({ ...page, now: Moments.later(2) }).notice?.text,
    ).toBe('Try again in 40 s');
    expect(turnedAway.view({ ...page, now: Moments.later(42) })).toMatchObject({
      disabled: false,
      notice: null,
    });
  });

  it('shows any other refusal and leaves the button on', () => {
    const view = new ObjectiveSyncButtonState()
      .pressed(press)
      .answered({ message: 'No.', retryAfterSeconds: null }, now)
      .view(page);

    expect(view).toMatchObject({
      button: 'Sync now',
      disabled: false,
      notice: { text: 'No.', tone: 'failed', source: 'press' },
    });
  });

  it('keeps a refusal to the objective it was answered for', () => {
    const refused = new ObjectiveSyncButtonState()
      .pressed(press)
      .answered({ message: 'No.', retryAfterSeconds: null }, now);

    expect(
      refused.view({ ...page, objectiveId: 'E_billing' }).notice,
    ).toBeNull();
  });
});

describe('ObjectiveSyncButtonState as the page renders without JavaScript', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    clockReadCount = 0;
  });

  it('shows the whole seconds Mission Control answered with', () => {
    vi.stubGlobal('Date', TickingDate);

    const opened = ObjectiveSyncButtonState.opened({
      objectiveId,
      answer: { message: 'x', retryAfterSeconds: 42 },
    });

    expect(opened.state.view({ ...page, now: opened.now }).notice?.text).toBe(
      'Try again in 42 s',
    );
  });
});
