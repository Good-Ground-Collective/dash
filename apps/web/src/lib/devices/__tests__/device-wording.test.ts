import { describe, expect, it } from 'vitest';
import type { DeviceToken } from '#lib/api/device-registry/device-token-contracts.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { deviceWording } from '#lib/devices/device-wording.ts';

const now = new Date('2026-11-26T18:00:00Z');

class Samples {
  static device(overrides: Partial<DeviceToken> = {}): DeviceToken {
    return {
      id: 'd1',
      name: 'Ada’s iPhone',
      platform: 'ios',
      createdAt: new Date('2026-11-01T23:30:00Z'),
      lastUsedAt: null,
      ...overrides,
    };
  }
}

const device = Samples.device.bind(Samples);

describe('DeviceWording', () => {
  it('names a device, falling back when it has no name', () => {
    expect(deviceWording.label(device())).toBe('Ada’s iPhone');
    expect(deviceWording.label(device({ name: null }))).toBe('Unnamed device');
    expect(deviceWording.label(device({ name: '  ' }))).toBe('Unnamed device');
  });

  it('calls ios an iPhone and any other platform a phone', () => {
    expect(deviceWording.platformLabel(device())).toBe('iPhone');
    expect(deviceWording.platformLabel(device({ platform: 'unknown' }))).toBe(
      'Phone',
    );
  });

  it('says when the device was added, in UTC', () => {
    expect(deviceWording.added(device())).toBe('Added Nov 1, 2026');
  });

  it('says how long ago the device was used', () => {
    const minutesAgo = (minutes: number): Date =>
      new Date(now.getTime() - minutes * 60_000);

    expect(deviceWording.used(null, now)).toBe('Never used');
    expect(deviceWording.used(minutesAgo(0.5), now)).toBe('Used just now');
    expect(deviceWording.used(minutesAgo(4), now)).toBe('Used 4 minutes ago');
    expect(deviceWording.used(minutesAgo(120), now)).toBe('Used 2 hours ago');
    expect(deviceWording.used(minutesAgo(60 * 24 * 90), now)).toBe(
      'Last used Aug 28, 2026',
    );
  });

  it('says a use ahead of now was just now', () => {
    const fiveMinutesAhead = new Date(now.getTime() + 5 * 60_000);

    expect(deviceWording.used(fiveMinutesAhead, now)).toBe('Used just now');
  });

  it('explains known codes and passes others through', () => {
    const refused = (code: string, message?: string): MissionControlError =>
      new MissionControlError({ path: 'x', status: 403, code, message });

    expect(deviceWording.explain(refused('SESSION_NOT_FRESH'))).toBe(
      'Confirm it’s you with a passkey to change your devices.',
    );
    expect(deviceWording.explain(refused('DEVICE_NOT_FOUND'))).toBe(
      'That device is already signed out.',
    );
    expect(deviceWording.explain(refused('ODD', 'Odd thing.'))).toBe(
      'Odd thing.',
    );
    expect(deviceWording.explain(new Error('boom'))).toBe(
      'Something went wrong. Try again.',
    );
  });
});
