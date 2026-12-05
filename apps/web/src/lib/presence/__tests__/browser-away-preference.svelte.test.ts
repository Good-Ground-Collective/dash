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

class Writes {
  readonly writes: {
    resolve: (presence: Presence) => void;
    reject: (error: Error) => void;
  }[] = [];

  readonly client = new StubPresenceClient({
    set: () =>
      new Promise<Presence>((resolve, reject) => {
        this.writes.push({ resolve, reject });
      }),
  });

  static settle(): Promise<void> {
    return new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
}

describe('BrowserAwayPreferenceSvelte overlapping choices', () => {
  it('stores the last choice, after the earlier one, whichever answer comes late', async () => {
    const { client, writes } = new Writes();
    const preference = new BrowserAwayPreferenceSvelte({ client });

    const first = preference.choose(true);
    const second = preference.choose(false);
    expect(preference.away).toBe(false);
    expect(client.sets).toEqual([true]);

    writes[0]?.resolve(Stored.presence(true));
    await first;
    expect(preference.away).toBe(false);
    await Writes.settle();
    expect(client.sets).toEqual([true, false]);

    writes[1]?.resolve(Stored.presence(false));
    await second;
    expect(preference.away).toBe(false);
    expect(preference.failure).toBeNull();
  });

  it('never sends a choice a newer one has already replaced', async () => {
    const { client, writes } = new Writes();
    const preference = new BrowserAwayPreferenceSvelte({ client });

    const first = preference.choose(true);
    const second = preference.choose(false);
    const third = preference.choose(true);
    writes[0]?.resolve(Stored.presence(true));
    await Promise.all([first, second]);
    await Writes.settle();
    writes[1]?.resolve(Stored.presence(true));
    await third;

    expect(client.sets).toEqual([true, true]);
    expect(preference.away).toBe(true);
  });

  it('keeps the later choice when the earlier one fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { client, writes } = new Writes();
    const preference = new BrowserAwayPreferenceSvelte({ client });

    const first = preference.choose(true);
    const second = preference.choose(false);
    writes[0]?.reject(new Error('503'));
    await first;
    expect(preference.away).toBe(false);
    expect(preference.failure).toBeNull();
    await Writes.settle();
    writes[1]?.resolve(Stored.presence(false));
    await second;

    expect(preference.away).toBe(false);
    expect(preference.failure).toBeNull();
  });
});

describe('BrowserAwayPreferenceSvelte overlapping failures', () => {
  it('goes back to what Mission Control last held when the latest choice fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { client, writes } = new Writes();
    const preference = new BrowserAwayPreferenceSvelte({ client });

    const first = preference.choose(true);
    writes[0]?.resolve(Stored.presence(true));
    await first;
    const second = preference.choose(false);
    writes[1]?.reject(new Error('503'));
    await second;

    expect(preference.away).toBe(true);
    expect(preference.failure).toBe(AwayWording.FAILURE);
  });
});

describe('BrowserAwayPreferenceSvelte following the viewer', () => {
  it('reads once on signing in without a remount, and never while signed out', async () => {
    const read = vi.fn(async () => Stored.presence(true));
    const preference = new BrowserAwayPreferenceSvelte({
      client: new StubPresenceClient({ read }),
    });

    preference.follow({ signedIn: false });
    expect(read).not.toHaveBeenCalled();

    preference.follow({ signedIn: true });
    preference.follow({ signedIn: true });
    await vi.waitFor(() => expect(preference.away).toBe(true));
    expect(read).toHaveBeenCalledTimes(1);

    preference.follow({ signedIn: false });
    preference.follow({ signedIn: true });
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  });
});

class Reads {
  readonly client = new StubPresenceClient({
    read: () =>
      new Promise<Presence>((resolve, reject) => {
        this.release = resolve;
        this.reject = reject;
      }),
  });

  release: (presence: Presence) => void = () => undefined;
  reject: (error: Error) => void = () => undefined;
}

describe('BrowserAwayPreferenceSvelte reads overtaken by newer changes', () => {
  it('keeps a choice stored while the read was on its way', async () => {
    const reads = new Reads();
    const preference = new BrowserAwayPreferenceSvelte({
      client: reads.client,
    });

    const refreshing = preference.refresh();
    await preference.choose(true);
    reads.release(Stored.presence(false));
    await refreshing;

    expect(preference.away).toBe(true);
    expect(preference.failure).toBeNull();
  });

  it('keeps a live event that landed while the read was on its way', async () => {
    const reads = new Reads();
    const preference = new BrowserAwayPreferenceSvelte({
      client: reads.client,
    });

    const refreshing = preference.refresh();
    preference.apply({ away: true });
    reads.release(Stored.presence(false));
    await refreshing;

    expect(preference.away).toBe(true);
  });

  it('applies a read nothing overtook', async () => {
    const reads = new Reads();
    const preference = new BrowserAwayPreferenceSvelte({
      client: reads.client,
    });

    const refreshing = preference.refresh();
    reads.release(Stored.presence(true));
    await refreshing;

    expect(preference.away).toBe(true);
  });

  it('still reverts a failed write, and a failed read changes nothing', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const reads = new Reads();
    const preference = new BrowserAwayPreferenceSvelte({
      client: new StubPresenceClient({
        read: () => reads.client.read(),
        set: vi.fn().mockRejectedValue(new Error('503')),
      }),
    });
    preference.apply({ away: true });

    await preference.choose(false);
    expect(preference.away).toBe(true);
    expect(preference.failure).toBe(AwayWording.FAILURE);

    const refreshing = preference.refresh();
    reads.reject(new Error('down'));
    await refreshing;
    expect(preference.away).toBe(true);
    expect(preference.failure).toBe(AwayWording.FAILURE);
  });
});
