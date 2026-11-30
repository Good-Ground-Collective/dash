import { describe, expect, it } from 'vitest';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { benchPairingWording } from '#lib/bench-pairing/bench-pairing-wording.ts';

describe('EnglishBenchPairingWording explaining', () => {
  it('says what an expired code means', () => {
    const cause = new MissionControlError({
      path: 'lookup',
      status: 410,
      code: 'BENCH_PAIRING_CODE_EXPIRED',
    });

    expect(benchPairingWording.explain(cause)).toBe(
      'That code has expired. Run pair on the bench for a new one.',
    );
  });

  it('says a bench ID is taken, not that a service account exists', () => {
    const cause = new MissionControlError({
      path: 'approve',
      status: 409,
      code: 'SERVICE_ACCOUNT_TAKEN',
      message: 'A service account for “mac-studio” already exists.',
    });

    expect(benchPairingWording.explain(cause)).toBe(
      'Another person already has a bench with that ID. Pick a different one.',
    );
  });

  it('falls back to Mission Control’s own words for a code it doesn’t know', () => {
    const cause = new MissionControlError({
      path: 'approve',
      status: 500,
      message: 'Mission Control is down',
    });

    expect(benchPairingWording.explain(cause)).toBe('Mission Control is down');
  });
});

describe('EnglishBenchPairingWording consequence', () => {
  it('warns that approving replaces the key of a bench that is already paired', () => {
    expect(
      benchPairingWording.consequence({
        benchId: ' mac-studio ',
        pairedBenchIds: ['mac-studio'],
      }),
    ).toBe(
      '“mac-studio” is already paired. Approving replaces its key, and the old key stops working at once.',
    );
  });

  it('says nothing for a bench that isn’t paired yet', () => {
    expect(
      benchPairingWording.consequence({
        benchId: 'linux-box',
        pairedBenchIds: ['mac-studio'],
      }),
    ).toBeNull();
  });
});
