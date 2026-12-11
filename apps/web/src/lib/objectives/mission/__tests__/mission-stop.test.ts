import { describe, expect, it } from 'vitest';
import { SampleMissions } from '#lib/objectives/__tests__/support/sample-missions.ts';
import { ObjectiveMission } from '#lib/objectives/mission/objective-mission.ts';
import {
  MissionStop,
  missionStopExpiryMilliseconds,
} from '#lib/objectives/mission/mission-stop.ts';

const requestedAt = new Date('2026-12-05T10:05:00Z');
const deliveredAt = new Date('2026-12-05T10:06:00Z');
const justAfter = new Date(requestedAt.getTime() + 60_000);
const bound = new Date(requestedAt.getTime() + missionStopExpiryMilliseconds);

class Stops {
  static of(
    stop: { deliveredAt: Date | null; expiredAt: Date | null } | null,
    complete = false,
  ): MissionStop {
    return new MissionStop({
      stop: stop === null ? null : { requestedAt, ...stop },
      complete,
    });
  }
}

describe('MissionStop', () => {
  it('can be asked for while none was made', () => {
    const none = Stops.of(null);

    expect(none.stateAt(justAfter)).toBe('none');
    expect(none.canAskAt(justAfter)).toBe(true);
    expect(none.expiresAt).toBeNull();
  });

  it('is requested while pending, and cannot be asked for again', () => {
    const pending = Stops.of({ deliveredAt: null, expiredAt: null });

    expect(pending.stateAt(justAfter)).toBe('requested');
    expect(pending.canAskAt(justAfter)).toBe(false);
    expect(pending.expiresAt).toEqual(bound);
  });

  it('is delivered once written to the session, and never expires', () => {
    const sent = Stops.of({ deliveredAt, expiredAt: null });

    expect(sent.stateAt(justAfter)).toBe('delivered');
    expect(sent.stateAt(new Date(bound.getTime() * 2))).toBe('delivered');
    expect(sent.canAskAt(justAfter)).toBe(false);
    expect(sent.expiresAt).toBeNull();
  });

  it('is expired once Mission Control reports expiredAt, and can be asked for again', () => {
    const lapsed = Stops.of({ deliveredAt: null, expiredAt: bound });

    expect(lapsed.stateAt(justAfter)).toBe('expired');
    expect(lapsed.canAskAt(justAfter)).toBe(true);
    expect(lapsed.expiresAt).toBeNull();
  });

  it('reads a pending stop as expired once six hours passed, without a refetch', () => {
    const pending = Stops.of({ deliveredAt: null, expiredAt: null });
    const before = new Date(bound.getTime() - 1);

    expect(pending.stateAt(before)).toBe('requested');
    expect(pending.canAskAt(before)).toBe(false);
    expect(pending.stateAt(bound)).toBe('expired');
    expect(pending.canAskAt(bound)).toBe(true);
  });

  it('cannot be asked for over a complete mission', () => {
    expect(Stops.of(null, true).canAskAt(justAfter)).toBe(false);
    expect(
      Stops.of({ deliveredAt: null, expiredAt: bound }, true).canAskAt(bound),
    ).toBe(false);
  });
});

describe('ObjectiveMission stop', () => {
  const requestedAt = new Date('2026-12-05T10:05:00Z');
  const now = new Date('2026-12-05T10:06:00Z');
  const running = SampleMissions.running();

  const withStop = (
    stop: {
      deliveredAt: Date | null;
      expiredAt: Date | null;
    } | null,
  ) =>
    new ObjectiveMission({
      report: {
        ...running,
        stop: stop === null ? null : { requestedAt, ...stop },
      },
    }).stopRequest;

  it('can be asked for while no stop was made', () => {
    const open = withStop(null);

    expect(open.stateAt(now)).toBe('none');
    expect(open.canAskAt(now)).toBe(true);
  });

  it('says requested, delivered or expired, and offers the button only when expired', () => {
    const asked = withStop({ deliveredAt: null, expiredAt: null });
    const sent = withStop({ deliveredAt: now, expiredAt: null });
    const lapsed = withStop({ deliveredAt: null, expiredAt: now });

    expect([asked.stateAt(now), asked.canAskAt(now)]).toEqual([
      'requested',
      false,
    ]);
    expect([sent.stateAt(now), sent.canAskAt(now)]).toEqual([
      'delivered',
      false,
    ]);
    expect([lapsed.stateAt(now), lapsed.canAskAt(now)]).toEqual([
      'expired',
      true,
    ]);
  });
});
