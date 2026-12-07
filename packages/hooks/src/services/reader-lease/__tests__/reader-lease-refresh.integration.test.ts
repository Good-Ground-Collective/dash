import { readFileSync } from 'node:fs';
import { chmod, readFile, readdir, stat, utimes } from 'node:fs/promises';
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
import type { RelayOutcome } from '#src/services/heartbeat-relay/heartbeat-relay.js';
import { TestRelay } from '#src/__tests__/support/test-relay.js';
import { FileHookLog } from '#src/services/hook-log/hook-log.js';
import { BestEffortReaderLeaseRefresh } from '#src/services/reader-lease/reader-lease-refresh.js';

const start = new Date('2026-12-07T10:00:00.000Z');
const renewalWaitMs = 2_000;
const exitWaitMs = 3_000;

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

  renewedAt(): Date | undefined {
    try {
      return new Date(
        readerLeaseSchema.parse(JSON.parse(readFileSync(this.file, 'utf8')))
          .renewedAt,
      );
    } catch {
      return undefined;
    }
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

/**
 * A relay's scratch state and fake Mission Control, and the lease the relay keeps. Only `Date` and
 * `setInterval` are faked, plus `setTimeout` when `fakeSleeps` is set: the renewer is on an interval,
 * and the relay's own sleeps and undici's timers stay real unless a test steps them itself, so a
 * delivery stuck on I/O cannot be run past its timeouts by moving fake time.
 */
class RelayLeaseRig {
  readonly state = new ScratchState();
  readonly probe = new LeaseProbe(this.state);
  readonly ingest: FakeIngest;
  private readonly fakeSleeps: boolean;

  private constructor(props: { ingest: FakeIngest; fakeSleeps: boolean }) {
    this.ingest = props.ingest;
    this.fakeSleeps = props.fakeSleeps;
    TestRelay.bind({ state: this.state, ingest: props.ingest });
  }

  async tearDown(): Promise<void> {
    try {
      if (this.fakeSleeps) {
        await FakeTimers.runUntil(TestRelay.settled());
      } else {
        await TestRelay.settled();
      }
    } finally {
      vi.restoreAllMocks();
      vi.useRealTimers();
      await this.ingest.stop();
      await this.state.remove();
    }
  }

  /**
   * Moves fake time forward ten seconds `steps` times. After each, waits for the renewer's tick at that
   * moment to rewrite the lease, which a relay that renews only after its delivery passes never does
   * while delivery is stuck, and expects it fresh.
   */
  async expectFreshEveryTenSeconds(steps: number): Promise<void> {
    for (let step = 0; step < steps; step += 1) {
      await vi.advanceTimersByTimeAsync(10_000);
      await this.keepLockRecent();
      await this.untilRenewedSince(new Date());

      expect(this.probe.freshAfter()).toBe(true);
    }
  }

  /**
   * Resolves with the relay's outcome. Its idle exit reads fake `Date`, which stands still, so fake time
   * moves on 100 ms at a time between real turns until the relay has finished.
   */
  async untilExit(running: Promise<RelayOutcome>): Promise<RelayOutcome> {
    let settled = false;
    const markSettled = (): void => {
      settled = true;
    };
    running.then(markSettled, markSettled);

    const waitingSince = performance.now();
    while (!settled) {
      if (performance.now() - waitingSince > exitWaitMs) {
        throw new Error(
          'The relay did not exit once Mission Control answered.',
        );
      }
      await vi.advanceTimersByTimeAsync(100);
      await this.keepLockRecent();
      await FakeTimers.untilTurnsPass(1);
    }
    return running;
  }

  /**
   * The relay lock reads a pid file older than the boot, by fake `Date` minus the uptime, as left over
   * and not held. Fake time moving ninety seconds on would put a freshly booted machine past that, so
   * the lock file is touched at the new fake time, as a relay that kept running on a real clock would.
   */
  private async keepLockRecent(): Promise<void> {
    const now = new Date();
    await utimes(this.state.config.relayPidPath, now, now).catch(() => {
      return;
    });
  }

  private async untilRenewedSince(moment: Date): Promise<void> {
    const waitingSince = performance.now();
    while ((this.probe.renewedAt()?.getTime() ?? 0) < moment.getTime()) {
      if (performance.now() - waitingSince > renewalWaitMs) {
        throw new Error(
          `The lease was not renewed since ${moment.toISOString()}; it was last renewed at ${this.probe.renewedAt()?.toISOString() ?? 'never'}.`,
        );
      }
      await FakeTimers.untilTurnsPass(1);
    }
  }

  static async start(props: { fakeSleeps: boolean }): Promise<RelayLeaseRig> {
    vi.useFakeTimers({
      toFake: props.fakeSleeps
        ? ['setTimeout', 'setInterval', 'Date']
        : ['setInterval', 'Date'],
    });
    return new RelayLeaseRig({
      ingest: await FakeIngest.start(),
      fakeSleeps: props.fakeSleeps,
    });
  }
}

describe('OutboxHeartbeatRelay reader lease', () => {
  let rig: RelayLeaseRig;

  beforeEach(async () => {
    rig = await RelayLeaseRig.start({ fakeSleeps: true });
  });

  afterEach(async () => {
    await rig.tearDown();
  });

  it('keeps the lease fresh while running, and for ten minutes after an idle exit', async () => {
    const running = TestRelay.start();
    await FakeTimers.fire(running, 1);

    expect(rig.probe.freshAfter()).toBe(true);
    expect(rig.probe.freshAfter(59_000)).toBe(true);

    expect(await FakeTimers.runUntil(running)).toBe('drained');

    expect(rig.probe.freshAfter(9 * 60_000)).toBe(true);
    expect(rig.probe.freshAfter(10 * 60_000)).toBe(false);
  });

  it('removes the lease when Mission Control refuses the key', async () => {
    rig.ingest.mode = 'refuse';
    await rig.state.writeEnvelope('session-aaa', 'q-1');

    expect(await TestRelay.run()).toBe('halted');

    expect(rig.probe.freshAfter()).toBe(false);
  });

  it('removes the lease when the bench daemon asks the relay to hand over', async () => {
    const running = TestRelay.start();
    await FakeTimers.fire(running, 1);
    expect(rig.probe.freshAfter()).toBe(true);
    await rig.state.installBenchService();

    expect(await FakeTimers.runUntil(running)).toBe('deferred');

    expect(rig.probe.freshAfter()).toBe(false);
  });
});

describe('OutboxHeartbeatRelay reader lease while delivery is stuck', () => {
  let rig: RelayLeaseRig;

  beforeEach(async () => {
    rig = await RelayLeaseRig.start({ fakeSleeps: false });
    await rig.state.writeTurns(1);
  });

  afterEach(async () => {
    await rig.tearDown();
  });

  it('keeps the lease fresh for ninety seconds while every delivery fails', async () => {
    await rig.ingest.stop();

    const running = TestRelay.start();
    await FakeTimers.untilTurnsPass(50);
    await rig.expectFreshEveryTenSeconds(9);

    await rig.ingest.restart();
    expect(await rig.untilExit(running)).toBe('drained');
  });

  it('keeps the lease fresh for ninety seconds while one delivery stays unanswered', async () => {
    rig.ingest.holdResponses();

    const running = TestRelay.start();
    await rig.ingest.untilRequestHeld();
    await rig.expectFreshEveryTenSeconds(9);

    rig.ingest.releaseResponses();
    expect(await rig.untilExit(running)).toBe('drained');
  });
});
