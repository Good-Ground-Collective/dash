import type { DeviceToken } from '#lib/api/device-tokens/device-token-contracts.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';

const platformLabels: ReadonlyMap<string, string> = new Map([
  ['ios', 'iPhone'],
]);

const messages: ReadonlyMap<string, string> = new Map([
  [
    'SESSION_NOT_FRESH',
    'Confirm it’s you with a passkey to change your devices.',
  ],
  ['DEVICE_NOT_FOUND', 'That device is already signed out.'],
]);

const dateFormat = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'medium',
  timeZone: 'UTC',
});

const relativeFormat = new Intl.RelativeTimeFormat('en-US', {
  numeric: 'auto',
});

const units: readonly { unit: Intl.RelativeTimeFormatUnit; seconds: number }[] =
  [
    { unit: 'day', seconds: 86_400 },
    { unit: 'hour', seconds: 3600 },
    { unit: 'minute', seconds: 60 },
  ];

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
    return `Added ${dateFormat.format(device.createdAt)}`;
  }

  used(lastUsedAt: Date | null, now: Date): string {
    if (lastUsedAt === null) return 'Never used';
    const seconds = Math.round((lastUsedAt.getTime() - now.getTime()) / 1000);
    if (Math.abs(seconds) < 60) return 'Used just now';
    const scale = units.find(
      (candidate) => Math.abs(seconds) >= candidate.seconds,
    );
    const unit = scale ?? { unit: 'minute', seconds: 60 };
    if (unit.unit === 'day' && Math.abs(seconds) >= 30 * 86_400) {
      return `Last used ${dateFormat.format(lastUsedAt)}`;
    }
    return `Used ${relativeFormat.format(Math.round(seconds / unit.seconds), unit.unit)}`;
  }

  explain(cause: unknown): string {
    if (!(cause instanceof MissionControlError)) {
      return 'Something went wrong. Try again.';
    }
    return messages.get(cause.code) ?? cause.message;
  }
}

export const deviceWording: DeviceWording = new EnglishDeviceWording();
