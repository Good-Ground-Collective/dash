import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  inject,
  it,
  vi,
} from 'vitest';

import { BenchPairingWorld } from '#src/auth/__tests__/support/bench-pairing/bench-pairing-world.ts';

const databaseUrl = inject('databaseUrl');
const rateLimitMax = 5;
const hourMilliseconds = 3_600_000;
let started: BenchPairingWorld | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    started = await BenchPairingWorld.start({
      serverUrl: databaseUrl,
      name: 'dash_test_identity_rate_limit',
      rateLimitMax,
    });
  }
});

afterAll(async () => {
  await started?.stop();
});

describe.skipIf(databaseUrl === null)('Polling for the key', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('is never refused as too many requests while the code is open, whatever else the address asks', async () => {
    const world = BenchPairingWorld.required(started);
    const { deviceCode } = await world.requestCode();
    const pollEveryMilliseconds = 5000;
    const polls = rateLimitMax + 3;
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });

    const keyStatuses: number[] = [];
    const sessionStatuses: number[] = [];
    for (let poll = 0; poll < polls; poll += 1) {
      vi.advanceTimersByTime(pollEveryMilliseconds);
      keyStatuses.push(await world.pollKey({ deviceCode }));
      if (poll % 3 === 0) {
        sessionStatuses.push(await world.readSession());
      }
    }

    expect(new Set(keyStatuses)).toEqual(new Set([400]));
    expect(new Set(sessionStatuses)).toEqual(new Set([200]));
  });

  it('refuses an address that reads past the limit, so the limiter is on', async () => {
    const world = BenchPairingWorld.required(started);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + hourMilliseconds });

    const statuses: number[] = [];
    for (let read = 0; read <= rateLimitMax; read += 1) {
      statuses.push(await world.readSession());
    }

    expect(statuses.slice(0, -1)).toEqual(
      Array.from({ length: rateLimitMax }, () => 200),
    );
    expect(statuses.at(-1)).toBe(429);
  });
});
