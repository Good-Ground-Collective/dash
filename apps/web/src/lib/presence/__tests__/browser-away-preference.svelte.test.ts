import { describe, expect, it, vi } from 'vitest';
import type { Presence } from '#lib/api/presence/presence-contracts.ts';
import type { PresenceSettingsClient } from '#lib/api/presence/presence-settings.ts';
import { AwayWording } from '#lib/presence/away-wording.ts';
import { BrowserAwayPreferenceSvelte } from '#lib/presence/browser-away-preference.svelte.ts';

class Stored {
  static presence(away: boolean): Presence {
    return { away, updatedAt: '2026-12-04T09:00:00.000Z' };
  }
}

class StubPresenceClient implements PresenceSettingsClient {
  readonly sets: boolean[] = [];

  constructor(
    private readonly props: {
      read?: () => Promise<Presence>;
      set?: (away: boolean) => Promise<Presence>;
    },
  ) {}

  read(): Promise<Presence> {
    return this.props.read?.() ?? Promise.resolve(Stored.presence(false));
  }

  set(props: { away: boolean }): Promise<Presence> {
    this.sets.push(props.away);
    return (
      this.props.set?.(props.away) ??
      Promise.resolve(Stored.presence(props.away))
    );
  }
}

describe('BrowserAwayPreferenceSvelte', () => {
  it('starts off, so nothing shows as away', () => {
    const preference = new BrowserAwayPreferenceSvelte({
      client: new StubPresenceClient({}),
    });

    expect(preference.away).toBe(false);
    expect(preference.failure).toBeNull();
  });

  it('takes the choice Mission Control holds', async () => {
    const preference = new BrowserAwayPreferenceSvelte({
      client: new StubPresenceClient({
        read: async () => Stored.presence(true),
      }),
    });

    await preference.refresh();

    expect(preference.away).toBe(true);
  });

  it('keeps what it had when Mission Control cannot answer a read', async () => {
    const preference = new BrowserAwayPreferenceSvelte({
      client: new StubPresenceClient({
        read: vi.fn().mockRejectedValue(new Error('down')),
      }),
    });
    preference.apply({ away: true });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await preference.refresh();

    expect(preference.away).toBe(true);
  });
});

describe('BrowserAwayPreferenceSvelte choosing', () => {
  it('shows a choice at once and stores it', async () => {
    let release: (presence: Presence) => void = () => undefined;
    const client = new StubPresenceClient({
      set: () =>
        new Promise<Presence>((resolve) => {
          release = resolve;
        }),
    });
    const preference = new BrowserAwayPreferenceSvelte({ client });

    const choosing = preference.choose(true);

    expect(preference.away).toBe(true);
    expect(client.sets).toEqual([true]);
    release(Stored.presence(true));
    await choosing;
    expect(preference.away).toBe(true);
    expect(preference.failure).toBeNull();
  });

  it('puts the choice back and says so when it cannot be stored', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const preference = new BrowserAwayPreferenceSvelte({
      client: new StubPresenceClient({
        set: vi.fn().mockRejectedValue(new Error('503')),
      }),
    });

    await preference.choose(true);

    expect(preference.away).toBe(false);
    expect(preference.failure).toBe(AwayWording.FAILURE);
  });
});

describe('BrowserAwayPreferenceSvelte after a failure or an event', () => {
  it('forgets an earlier failure when the next choice is made', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const set = vi
      .fn<(away: boolean) => Promise<Presence>>()
      .mockRejectedValueOnce(new Error('503'))
      .mockResolvedValueOnce(Stored.presence(true));
    const preference = new BrowserAwayPreferenceSvelte({
      client: new StubPresenceClient({ set }),
    });

    await preference.choose(true);
    await preference.choose(true);

    expect(preference.away).toBe(true);
    expect(preference.failure).toBeNull();
  });

  it('follows another device’s event', () => {
    const preference = new BrowserAwayPreferenceSvelte({
      client: new StubPresenceClient({}),
    });

    preference.apply({ away: true });
    expect(preference.away).toBe(true);

    preference.apply({ away: false });
    expect(preference.away).toBe(false);
  });

  it('keeps what the person just chose over an event that lands while it is stored', async () => {
    let release: (presence: Presence) => void = () => undefined;
    const preference = new BrowserAwayPreferenceSvelte({
      client: new StubPresenceClient({
        set: () =>
          new Promise<Presence>((resolve) => {
            release = resolve;
          }),
      }),
    });

    const choosing = preference.choose(true);
    preference.apply({ away: false });

    expect(preference.away).toBe(true);
    release(Stored.presence(true));
    await choosing;
    expect(preference.away).toBe(true);
  });
});
