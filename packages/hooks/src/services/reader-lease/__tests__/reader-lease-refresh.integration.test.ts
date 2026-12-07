import { chmod, readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';

import {
  ReaderLeases,
  SessionMailbox,
  readerLeaseSchema,
} from '@good-ground-collective/agentic-communication-standards/mailbox';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeIngest } from '#src/__tests__/support/fake-ingest.js';
import { FakeTimers } from '#src/__tests__/support/fake-timers.js';
import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { TestRelay } from '#src/__tests__/support/test-relay.js';
import { FileHookLog } from '#src/services/hook-log/hook-log.js';
import { BestEffortReaderLeaseRefresh } from '#src/services/reader-lease/reader-lease-refresh.js';

const start = new Date('2026-12-07T10:00:00.000Z');

/** Reads back the lease the code under test keeps in a scratch mailbox root. */
class LeaseProbe {
  private readonly state: ScratchState;

  constructor(state: ScratchState) {
    this.state = state;
  }

  get file(): string {
    return SessionMailbox.readerFile(
      this.state.config.mailboxRoot,
      'hooks-relay',
    );
  }

  freshAfter(ms = 0): boolean {
    return ReaderLeases.anyFresh(
      this.state.config.mailboxRoot,
      new Date(Date.now() + ms),
    );
  }
}

describe('BestEffortReaderLeaseRefresh', () => {
  let state: ScratchState;
  let probe: LeaseProbe;
  let refresh: BestEffortReaderLeaseRefresh;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: start });
    state = new ScratchState();
    probe = new LeaseProbe(state);
    refresh = new BestEffortReaderLeaseRefresh({
      root: state.config.mailboxRoot,
      reader: 'hooks-relay',
      log: new FileHookLog({ logPath: state.config.relayLogPath }),
      intervalMs: 10_000,
      ttlMs: 60_000,
    });
  });

  afterEach(async () => {
    vi.useRealTimers();
    await state.remove();
  });

  it('writes a private lease that expires after the TTL and leaves no temporary file', async () => {
    await refresh.refreshIfDue();

    const lease = readerLeaseSchema.parse(
      JSON.parse(await readFile(probe.file, 'utf8')),
    );
    expect(lease).toEqual({
      reader: 'hooks-relay',
      pid: process.pid,
      renewedAt: '2026-12-07T10:00:00.000Z',
      expiresAt: '2026-12-07T10:01:00.000Z',
    });
    expect((await stat(probe.file)).mode & 0o777).toBe(0o600);
    expect((await stat(path.dirname(probe.file))).mode & 0o777).toBe(0o700);
    expect(await readdir(path.dirname(probe.file))).toEqual([
      'hooks-relay.json',
    ]);
  });

  it('renews only once the interval has passed', async () => {
    await refresh.refreshIfDue();
    vi.setSystemTime(new Date(start.getTime() + 9_999));
    await refresh.refreshIfDue();

    expect(await readFile(probe.file, 'utf8')).toContain(
      '"renewedAt":"2026-12-07T10:00:00.000Z"',
    );

    vi.setSystemTime(new Date(start.getTime() + 10_000));
    await refresh.refreshIfDue();

    expect(await readFile(probe.file, 'utf8')).toContain(
      '"renewedAt":"2026-12-07T10:00:10.000Z"',
    );
  });
});

describe('BestEffortReaderLeaseRefresh expiry', () => {
  let state: ScratchState;
  let probe: LeaseProbe;
  let refresh: BestEffortReaderLeaseRefresh;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: start });
    state = new ScratchState();
    probe = new LeaseProbe(state);
    refresh = new BestEffortReaderLeaseRefresh({
      root: state.config.mailboxRoot,
      reader: 'hooks-relay',
      log: new FileHookLog({ logPath: state.config.relayLogPath }),
      intervalMs: 10_000,
      ttlMs: 60_000,
    });
  });

  afterEach(async () => {
    vi.useRealTimers();
    await state.remove();
  });

  it('stops counting as a reader once the lease expires, as after a kill', async () => {
    await refresh.refreshIfDue();
    expect(probe.freshAfter()).toBe(true);

    expect(probe.freshAfter(60_000)).toBe(false);
  });

  it('renews with a longer TTL when asked', async () => {
    await refresh.renew(BestEffortReaderLeaseRefresh.IDLE_TTL_MS);

    expect(probe.freshAfter(9 * 60_000)).toBe(true);
    expect(probe.freshAfter(10 * 60_000)).toBe(false);
  });

  it('removes the lease, and removing it again is fine', async () => {
    await refresh.renew();

    await refresh.remove();
    await refresh.remove();

    expect(probe.freshAfter()).toBe(false);
  });

  it('logs a failure once per run of failures and swallows it', async () => {
    await refresh.renew();
    await chmod(path.dirname(probe.file), 0o500);

    try {
      await refresh.renew();
      await refresh.renew();
    } finally {
      await chmod(path.dirname(probe.file), 0o700);
    }

    expect((await state.relayLog()).match(/Z reader-lease pid=/g)).toHaveLength(
      1,
    );
  });
});

describe('OutboxHeartbeatRelay reader lease', () => {
  let state: ScratchState;
  let ingest: FakeIngest;
  let probe: LeaseProbe;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
    state = new ScratchState();
    ingest = await FakeIngest.start();
    TestRelay.bind({ state, ingest });
    probe = new LeaseProbe(state);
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

  it('keeps the lease fresh while running, and for ten minutes after an idle exit', async () => {
    const running = TestRelay.start();
    await FakeTimers.fire(running, 1);

    expect(probe.freshAfter()).toBe(true);
    expect(probe.freshAfter(59_000)).toBe(true);

    expect(await FakeTimers.runUntil(running)).toBe('drained');

    expect(probe.freshAfter(9 * 60_000)).toBe(true);
    expect(probe.freshAfter(10 * 60_000)).toBe(false);
  });

  it('removes the lease when Mission Control refuses the key', async () => {
    ingest.mode = 'refuse';
    await state.writeEnvelope('session-aaa', 'q-1');

    expect(await TestRelay.run()).toBe('halted');

    expect(probe.freshAfter()).toBe(false);
  });

  it('removes the lease when the bench daemon asks the relay to hand over', async () => {
    const running = TestRelay.start();
    await FakeTimers.fire(running, 1);
    expect(probe.freshAfter()).toBe(true);
    await state.installBenchService();

    expect(await FakeTimers.runUntil(running)).toBe('deferred');

    expect(probe.freshAfter()).toBe(false);
  });
});
