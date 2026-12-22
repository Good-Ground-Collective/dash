import type { DeviceToken } from '#lib/api/device-registry/device-token-contracts.ts';
import { LastUsedWording } from '#lib/wording/last-used-wording.ts';
import { MissionControlErrorWording } from '#lib/wording/mission-control-error-wording.ts';

const platformLabels: ReadonlyMap<string, string> = new Map([
  ['ios', 'iPhone'],
]);

const lastUsed = new LastUsedWording();

const errors = new MissionControlErrorWording({
  messages: new Map([
    [
      'SESSION_NOT_FRESH',
      'Confirm it’s you with a passkey to change your devices.',
    ],
    ['DEVICE_NOT_FOUND', 'That device is already signed out.'],
  ]),
});

/** What the Devices panel says about a person's signed-in phones and its errors. */
export interface DeviceWording {
  /** The device's name, or “Unnamed device”. */
  label(device: DeviceToken): string;
  /** “iPhone” for `ios`, otherwise “Phone”. */
  platformLabel(device: DeviceToken): string;
  /** “Added Nov 26, 2026”, in UTC. */
  added(device: DeviceToken): string;
  /** “Used 4 minutes ago”, or “Never used”. Within a minute it is “Used just now”. */
  used(lastUsedAt: Date | null, now: Date): string;
  /** A sentence for the person, from Mission Control's error code or message. */
  explain(cause: unknown): string;
}

/** The panel's wording in US English, with dates in UTC. */
export class EnglishDeviceWording implements DeviceWording {
  label(device: DeviceToken): string {
    const name = device.name?.trim() ?? '';
    return name === '' ? 'Unnamed device' : name;
  }

  platformLabel(device: DeviceToken): string {
    return platformLabels.get(device.platform) ?? 'Phone';
  }

  added(device: DeviceToken): string {
    return `Added ${lastUsed.date(device.createdAt)}`;
  }

  used(lastUsedAt: Date | null, now: Date): string {
    return lastUsed.used(lastUsedAt, now);
  }

  explain(cause: unknown): string {
    return errors.explain(cause);
  }
}

export const deviceWording: DeviceWording = new EnglishDeviceWording();
