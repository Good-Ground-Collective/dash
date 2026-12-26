import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ObjectiveSyncCooldownError } from '#src/objectives/errors.ts';
import { WindowObjectiveSyncCooldown } from '#src/objectives/services/objective-sync-now/objective-sync-cooldown.ts';

const connection = { connectionId: 'connection-a' };
const start = new Date('2026-11-26T12:00:00.000Z');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: start });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('WindowObjectiveSyncCooldown', () => {
  it('refuses a connection for 60 seconds, and no other connection', () => {
    const cooldown = new WindowObjectiveSyncCooldown();
    cooldown.attempt(connection);
    vi.setSystemTime(new Date(start.getTime() + 59_500));

    expect(() => cooldown.attempt(connection)).toThrow(
      expect.objectContaining({ retryAfterSeconds: 1 }),
    );
    expect(() =>
      cooldown.attempt({ connectionId: 'connection-b' }),
    ).not.toThrow();
    vi.setSystemTime(new Date(start.getTime() + 60_000));
    expect(() => cooldown.attempt(connection)).not.toThrow();
  });

  it('lets a released connection be read again at once', () => {
    const cooldown = new WindowObjectiveSyncCooldown();

    cooldown.attempt(connection)();

    expect(() => cooldown.attempt(connection)).not.toThrow();
  });

  it('keeps a later window when an expired one is released', () => {
    const cooldown = new WindowObjectiveSyncCooldown();
    const releaseFirst = cooldown.attempt(connection);
    vi.setSystemTime(new Date(start.getTime() + 61_000));
    cooldown.attempt(connection);

    releaseFirst();

    expect(() => cooldown.attempt(connection)).toThrow(
      ObjectiveSyncCooldownError,
    );
  });
});
