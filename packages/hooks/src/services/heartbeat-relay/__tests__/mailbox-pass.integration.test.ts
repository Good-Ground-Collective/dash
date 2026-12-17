import { readFile } from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeIngest } from '#src/__tests__/support/fake-ingest.js';
import { FakeTimers } from '#src/__tests__/support/fake-timers.js';
import { RelayFixture } from '#src/__tests__/support/relay-fixture/relay-fixture.js';
import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { TestRelay } from '#src/__tests__/support/test-relay.js';

let state: ScratchState;
let ingest: FakeIngest;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
  state = new ScratchState();
  ingest = await FakeIngest.start();
  TestRelay.bind({ state, ingest });
  RelayFixture.bind(state);
});

afterEach(async () => {
  try {
    await FakeTimers.runUntil(TestRelay.settled());
  } finally {
    vi.restoreAllMocks();
    vi.useRealTimers();
    await ingest.stop();
    await state.remove();
  }
});

describe('OutboxHeartbeatRelay idle exit with an artifact awaiting its verdict', () => {
  const artifactId = '2d8b4c5a-7e3f-4a0c-9b49-5f6e7d8c9a03';
  const key = `${artifactId}.v2`;
  const verdictLifetimeMs = 120_000;

  it('stays running, then writes the verdict that arrives, ends the wait and exits', async () => {
    const mailbox = await state.createSession(RelayFixture.SESSION);
    await RelayFixture.saveAwaitingVerdicts({ [key]: 0 });

    const running = TestRelay.start();
    await FakeTimers.fire(running, 40);
    expect(await TestRelay.exists(state.config.relayPidPath)).toBe(true);
    expect(ingest.inboxRoute.polls).toBe(14);
    expect(await RelayFixture.awaitingVerdicts()).toEqual([key]);

    ingest.inboxRoute.items = [RelayFixture.verdictItem(artifactId, 2)];

    expect(await FakeTimers.runUntil(running)).toBe('drained');
    expect(
      JSON.parse(await readFile(mailbox.statusFile(artifactId, 2), 'utf8')),
    ).toEqual(RelayFixture.verdictItem(artifactId, 2).envelope);
    expect(await RelayFixture.awaitingVerdicts()).toEqual([]);
  });

  it('gives up after two minutes without a verdict and exits', async () => {
    await state.createSession(RelayFixture.SESSION);
    await RelayFixture.saveAwaitingVerdicts({ [key]: 0 });
    const running = TestRelay.start();
    await FakeTimers.fire(running, 3);
    expect(await TestRelay.exists(state.config.relayPidPath)).toBe(true);

    vi.setSystemTime(Date.now() + verdictLifetimeMs + 1);
    await state.keepRelayLockRecent();

    expect(await FakeTimers.runUntil(running)).toBe('drained');
    expect(await RelayFixture.awaitingVerdicts()).toEqual([]);
  });

  it('still writes a verdict that arrives after it gave up', async () => {
    const mailbox = await state.createSession(RelayFixture.SESSION);
    await RelayFixture.saveAwaitingVerdicts({ [key]: verdictLifetimeMs + 1 });
    expect(await TestRelay.run()).toBe('drained');
    ingest.inboxRoute.items = [RelayFixture.verdictItem(artifactId, 2)];

    expect(await TestRelay.run()).toBe('drained');

    expect(
      JSON.parse(await readFile(mailbox.statusFile(artifactId, 2), 'utf8')),
    ).toEqual(RelayFixture.verdictItem(artifactId, 2).envelope);
  });
});
