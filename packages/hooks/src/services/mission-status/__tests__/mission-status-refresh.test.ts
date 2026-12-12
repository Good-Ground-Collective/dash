import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AmbiguousCloneStatus } from '#src/__tests__/support/fake-flight-rules/ambiguous-clone-status.js';
import { FakeFlightRules } from '#src/__tests__/support/fake-flight-rules/fake-flight-rules.js';
import { FakeIngest } from '#src/__tests__/support/fake-ingest.js';
import { FakeTimers } from '#src/__tests__/support/fake-timers.js';
import { RealWait } from '#src/__tests__/support/real-wait/real-wait.js';
import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { MissionControlMailbox } from '#src/services/mission-control-mailbox/mission-control-mailbox.js';
import { FileMissionScopeStore } from '#src/services/mission-scope/mission-scope-store.js';
import {
  FlightRulesMissionSource,
  type MissionScopeRequest,
  type MissionSource,
} from '#src/services/mission-status/flight-rules-mission-source.js';
import { BestEffortMissionStatusRefresh } from '#src/services/mission-status/mission-status-refresh.js';
import { FileSessionLedger } from '#src/services/session-ledger/session-ledger.js';

let state: ScratchState;
let ingest: FakeIngest;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
  state = new ScratchState();
  ingest = await FakeIngest.start();
});

afterEach(async () => {
  vi.useRealTimers();
  await ingest.stop();
  await state.remove();
});

/** The first read of mission 10 waits until `release`, as a slow flight-rules does; every other read is instant. */
class SlowFirstSource implements MissionSource {
  readonly reads: string[] = [];
  private readonly gate = Promise.withResolvers<void>();

  async read(request: MissionScopeRequest): ReturnType<MissionSource['read']> {
    this.reads.push(request.id);
    const firstOfTen =
      request.id === '10' &&
      this.reads.filter((id) => id === '10').length === 1;
    if (firstOfTen) {
      await this.gate.promise;
    }

    return FakeFlightRules.snapshot({ id: request.id });
  }

  release(): void {
    this.gate.resolve();
  }
}

describe('mission status carrying ticket repositories and bases', () => {
  it('reports what flight-rules printed, with every ticket repository and the go-ahead bases unchanged', async () => {
    const fake = await FakeFlightRules.install(state.directory);
    try {
      await fake.printsText(FakeFlightRules.printedFutureStatus());
      const store = new FileMissionScopeStore({ config: state.config });
      await store.record({
        sessionId: 'session-a',
        harness: 'claude-code',
        kind: 'epic',
        id: '10',
        cwd: state.directory,
        repository: 'example-org/example-repo',
        startedAt: '2026-12-05T10:00:00.000Z',
      });
      const refresh = new BestEffortMissionStatusRefresh({
        scopes: store,
        ledger: new FileSessionLedger({ config: state.config }),
        source: new FlightRulesMissionSource(),
        mailbox: new MissionControlMailbox({
          config: state.relayConfig(ingest.url),
        }),
        log: { failure: vi.fn(), notice: vi.fn() },
        intervalMs: 60_000,
      });

      await refresh.refreshIfDue();
      await RealWait.until(
        () => ingest.missionsRoute.reports.length === 1,
        'the report',
      );

      const { status } = ingest.missionsRoute.reports[0]!.payload;
      expect(status.inFlight[0]?.ticket.repository).toBe('example/gadgets');
      expect(status.run?.goAhead.bases).toEqual({
        'example/gadgets': 'release/1.x',
        'example/widgets': 'main',
      });
      expect(status).toEqual(FakeFlightRules.futureStatus());
    } finally {
      await fake.restorePath();
    }
  });
});

describe('mission status carrying per-repository status', () => {
  it('reports the repositories without any clone path or local path', async () => {
    const fake = await FakeFlightRules.install(state.directory);
    try {
      await fake.printsText(AmbiguousCloneStatus.printed());
      const store = new FileMissionScopeStore({ config: state.config });
      await store.record({
        sessionId: 'session-a',
        harness: 'claude-code',
        kind: 'epic',
        id: '888',
        cwd: state.directory,
        repository: 'example/dash',
        startedAt: '2026-12-05T10:00:00.000Z',
      });
      const refresh = new BestEffortMissionStatusRefresh({
        scopes: store,
        ledger: new FileSessionLedger({ config: state.config }),
        source: new FlightRulesMissionSource(),
        mailbox: new MissionControlMailbox({
          config: state.relayConfig(ingest.url),
        }),
        log: { failure: vi.fn(), notice: vi.fn() },
        intervalMs: 60_000,
      });

      await refresh.refreshIfDue();
      await RealWait.until(
        () => ingest.missionsRoute.reports.length === 1,
        'the report',
      );

      const { status } = ingest.missionsRoute.reports[0]!.payload;
      const sent = JSON.stringify(status);
      expect(sent).not.toContain('clonePath');
      expect(sent).not.toContain('/Users/example');
      expect(status.awaitingHuman[0]?.repository).toBe('example/dash');
      expect(status.repositories?.[0]?.signals).toBe('unread');
    } finally {
      await fake.restorePath();
    }
  });
});

describe('mission status per-mission interval', () => {
  it('never reads a mission twice within the interval, however long an earlier mission took', async () => {
    const store = new FileMissionScopeStore({ config: state.config });
    const base = {
      harness: 'claude-code',
      kind: 'epic',
      cwd: state.directory,
      repository: 'example-org/example-repo',
      startedAt: '2026-12-05T10:00:00.000Z',
    } as const;
    await store.record({ ...base, sessionId: 'session-a', id: '10' });
    await store.record({ ...base, sessionId: 'session-b', id: '11' });
    const source = new SlowFirstSource();
    const refresh = new BestEffortMissionStatusRefresh({
      scopes: store,
      ledger: new FileSessionLedger({ config: state.config }),
      source,
      mailbox: new MissionControlMailbox({
        config: state.relayConfig(ingest.url),
      }),
      log: { failure: vi.fn(), notice: vi.fn() },
      intervalMs: 60_000,
    });
    const startedAt = Date.now();
    const reported = (count: number) =>
      RealWait.until(
        () => ingest.missionsRoute.reports.length === count,
        `${count} report(s)`,
      );

    await refresh.refreshIfDue();
    await RealWait.until(() => source.reads.length === 1, 'the first read');
    vi.setSystemTime(startedAt + 25_000);
    source.release();
    await reported(2);
    await FakeTimers.untilTurnsPass(50);

    vi.setSystemTime(startedAt + 60_000);
    await refresh.refreshIfDue();
    await reported(3);
    await FakeTimers.untilTurnsPass(50);

    vi.setSystemTime(startedAt + 84_000);
    await refresh.refreshIfDue();
    await FakeTimers.untilTurnsPass(50);
    expect(source.reads).toEqual(['10', '11', '10']);

    vi.setSystemTime(startedAt + 86_000);
    await refresh.refreshIfDue();
    await reported(4);
    expect(source.reads).toEqual(['10', '11', '10', '11']);
  });
});
