import { readFile, readdir, stat } from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeIngest } from '#src/__tests__/support/fake-ingest.js';
import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { TestRelay } from '#src/__tests__/support/test-relay.js';
import { MissionControlUnavailableError } from '#src/errors.js';
import { MissionControlMailbox } from '#src/services/mission-control-mailbox/mission-control-mailbox.js';
import { FilePresenceCache } from '#src/services/presence-cache/presence-cache.js';

let state: ScratchState;
let ingest: FakeIngest;
let cache: FilePresenceCache;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  state = new ScratchState();
  ingest = await FakeIngest.start();
  cache = new FilePresenceCache({
    config: state.config,
    mailbox: new MissionControlMailbox({
      config: state.relayConfig(ingest.url),
    }),
  });
});

afterEach(async () => {
  vi.useRealTimers();
  await ingest.stop();
  await state.remove();
});

class CacheFixture {
  static async read(): Promise<{
    away: boolean;
    updatedAt: string | null;
    fetchedAt: string;
  }> {
    return JSON.parse(await readFile(state.config.awayCachePath, 'utf8'));
  }
}

describe('FilePresenceCache', () => {
  it('writes away, updatedAt and fetchedAt to away.json in the state folder, readable by its owner only, leaving no temporary file', async () => {
    vi.setSystemTime(new Date('2026-12-04T10:00:05.000Z'));
    ingest.setAway(true);

    await cache.refresh();

    expect(await CacheFixture.read()).toEqual({
      away: true,
      updatedAt: '2026-12-04T10:00:00.000Z',
      fetchedAt: '2026-12-04T10:00:05.000Z',
    });
    expect((await stat(state.config.awayCachePath)).mode & 0o777).toBe(0o600);
    expect(await readdir(state.directory)).not.toContain(
      expect.stringMatching(/\.tmp$/),
    );
  });

  it('asks with the ETag it was given and renews only fetchedAt on a 304', async () => {
    vi.setSystemTime(new Date('2026-12-04T10:00:05.000Z'));
    ingest.setAway(true);
    await cache.refresh();
    vi.setSystemTime(new Date('2026-12-04T10:00:15.000Z'));

    await cache.refresh();

    expect(ingest.presenceRoute.requests).toEqual([undefined, '"presence-2"']);
    expect(await CacheFixture.read()).toEqual({
      away: true,
      updatedAt: '2026-12-04T10:00:00.000Z',
      fetchedAt: '2026-12-04T10:00:15.000Z',
    });
  });

  it('follows a change of the flag', async () => {
    ingest.setAway(true);
    await cache.refresh();
    ingest.setAway(false);

    await cache.refresh();

    expect(await CacheFixture.read()).toMatchObject({ away: false });
  });

  it('keeps the last cache and throws when Mission Control fails', async () => {
    ingest.setAway(true);
    await cache.refresh();
    ingest.presenceRoute.status = 503;

    await expect(cache.refresh()).rejects.toBeInstanceOf(
      MissionControlUnavailableError,
    );

    expect(await CacheFixture.read()).toMatchObject({ away: true });
    expect(await TestRelay.exists(state.config.awayCachePath)).toBe(true);
  });
});
