import { describe, expect, it } from 'vitest';
import {
  MissionHealth,
  missionSilenceLimitMilliseconds,
} from '#lib/objectives/mission/mission-health.ts';
import type { MissionState } from '#lib/objectives/mission/mission-wording.ts';

const receivedAt = new Date('2026-12-05T10:00:00Z');

class Health {
  static of(state: MissionState, goAheadGivenAt: string | null = null) {
    return new MissionHealth({ state, receivedAt, goAheadGivenAt });
  }

  static after(milliseconds: number): Date {
    return new Date(receivedAt.getTime() + milliseconds);
  }
}

describe('MissionHealth.stateAt', () => {
  it('reads running just after a report, and says it reported just now', () => {
    const reading = Health.of('running').stateAt(Health.after(5_000));

    expect(reading.status).toBe('running');
    expect(reading.label).toBe('Running');
    expect(reading.reportedAgo).toBe('just now');
  });

  it('keeps the reported time ticking as minutes pass', () => {
    const health = Health.of('running');

    expect(health.stateAt(Health.after(60_000)).reportedAgo).toBe(
      '1 minute ago',
    );
    expect(health.stateAt(Health.after(2 * 60_000)).reportedAgo).toBe(
      '2 minutes ago',
    );
  });

  it('is not silent exactly three minutes after the report, and is silent a millisecond later', () => {
    const health = Health.of('running');

    expect(
      health.stateAt(Health.after(missionSilenceLimitMilliseconds)).status,
    ).toBe('running');
    const silent = health.stateAt(
      Health.after(missionSilenceLimitMilliseconds + 1),
    );
    expect(silent.status).toBe('silent');
    expect(silent.label).toBe('Stopped reporting');
    expect(silent.tone).toBe('bad');
  });

  it('measures silence from receivedAt, so a new report clears it', () => {
    const newer = new MissionHealth({
      state: 'running',
      receivedAt: Health.after(10 * 60_000),
      goAheadGivenAt: null,
    });
    const now = Health.after(10 * 60_000 + 30_000);

    expect(Health.of('running').stateAt(now).status).toBe('silent');
    expect(newer.stateAt(now).status).toBe('running');
  });

  it('reads waiting on you while reporting, and silent once it stops', () => {
    const health = Health.of('waiting');

    expect(health.stateAt(Health.after(60_000)).label).toBe('Waiting on you');
    expect(health.stateAt(Health.after(4 * 60_000)).status).toBe('silent');
  });

  it('stays complete however long ago it reported', () => {
    const reading = Health.of('complete').stateAt(
      Health.after(24 * 60 * 60_000),
    );

    expect(reading.status).toBe('complete');
    expect(reading.label).toBe('Complete');
  });

  it('says when the go-ahead was given only when the snapshot carries a run', () => {
    const given = Health.of('running', '2026-12-05T08:00:00Z');
    const now = Health.after(60_000);

    expect(given.stateAt(now).goAheadAgo).toBe('2 hours ago');
    expect(Health.of('running').stateAt(now).goAheadAgo).toBeNull();
    expect(
      Health.of('running', 'not a time').stateAt(now).goAheadAgo,
    ).toBeNull();
  });
});

describe('MissionHealth construction', () => {
  it('refuses a state that is not a mission state', () => {
    expect(() =>
      Reflect.construct(MissionHealth, [
        { state: 'bogus', receivedAt, goAheadGivenAt: null },
      ]),
    ).toThrow();
  });
});
