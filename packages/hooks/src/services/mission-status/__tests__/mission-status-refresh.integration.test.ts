import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeFlightRules } from '#src/__tests__/support/fake-flight-rules/fake-flight-rules.js';
import { FakeIngest } from '#src/__tests__/support/fake-ingest.js';
import { FakeTimers } from '#src/__tests__/support/fake-timers.js';
import { RealWait } from '#src/__tests__/support/real-wait/real-wait.js';
import { RecordedPayloads } from '#src/__tests__/support/recorded-payloads.js';
import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { TestRelay } from '#src/__tests__/support/test-relay.js';
import { MissionControlRefusedKeyError } from '#src/errors.js';
import type { RelayOutcome } from '#src/services/heartbeat-relay/heartbeat-relay.js';
import { MissionControlMailbox } from '#src/services/mission-control-mailbox/mission-control-mailbox.js';
import type { MissionScopeRecord } from '#src/services/mission-scope/mission-scope-record.js';
import { FileMissionScopeStore } from '#src/services/mission-scope/mission-scope-store.js';
import type { MissionSource } from '#src/services/mission-status/flight-rules-mission-source.js';
import { BestEffortMissionStatusRefresh } from '#src/services/mission-status/mission-status-refresh.js';
import { FileSessionLedger } from '#src/services/session-ledger/session-ledger.js';

let state: ScratchState;
let ingest: FakeIngest;
let fake: FakeFlightRules | undefined;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
  state = new ScratchState();
  ingest = await FakeIngest.start();
  TestRelay.bind({ state, ingest });
});

afterEach(async () => {
  try {
    await FakeTimers.runUntil(TestRelay.settled());
  } finally {
    await fake?.restorePath();
    fake = undefined;
    vi.restoreAllMocks();
    vi.useRealTimers();
    await ingest.stop();
    await state.remove();
  }
});

/** What the scenarios share: a scope record, the log, a relay that outlives its first pass, and a refresher on the fake ingest. */
class MissionScenario {
  static scope(changes: Partial<MissionScopeRecord> = {}): MissionScopeRecord {
    return {
      sessionId: 'session-a',
      harness: 'claude-code',
      kind: 'epic',
      id: '10',
      cwd: state.directory,
      repository: 'example-org/example-repo',
      startedAt: '2026-12-05T10:00:00.000Z',
      ...changes,
    };
  }

  static async record(
    ...changes: Partial<MissionScopeRecord>[]
  ): Promise<void> {
    const store = new FileMissionScopeStore({ config: state.config });

    for (const change of changes) {
      await store.record(MissionScenario.scope(change));
    }
  }

  static async logged(text: string): Promise<boolean> {
    return (await state.relayLog()).includes(text);
  }

  /** Runs a relay that is still polling while its first mission pass finishes, then lets it exit. */
  static async relayThrough(
    done: () => boolean | Promise<boolean>,
  ): Promise<RelayOutcome> {
    const running = TestRelay.start();

    await FakeTimers.fire(running, 1);
    await RealWait.until(done, 'the mission pass to finish');
    await FakeTimers.untilTurnsPass(20);

    return FakeTimers.runUntil(running);
  }

  static refresh(source: MissionSource): BestEffortMissionStatusRefresh {
    return new BestEffortMissionStatusRefresh({
      scopes: new FileMissionScopeStore({ config: state.config }),
      ledger: new FileSessionLedger({ config: state.config }),
      source,
      mailbox: new MissionControlMailbox({
        config: state.relayConfig(ingest.url),
      }),
      log: { failure: vi.fn(), notice: vi.fn() },
      intervalMs: 60_000,
    });
  }
}

class CountingSource implements MissionSource {
  reads = 0;

  read(): ReturnType<MissionSource['read']> {
    this.reads += 1;
    return Promise.resolve(FakeFlightRules.snapshot());
  }
}

describe('mission status in the relay', () => {
  it('starts nothing, posts nothing and logs one line when flight-rules is not installed', async () => {
    fake = await FakeFlightRules.uninstalled(state.directory);
    await MissionScenario.record({});

    await MissionScenario.relayThrough(() =>
      MissionScenario.logged('flight-rules is not installed'),
    );

    expect(ingest.missionsRoute.requests).toBe(0);
    const lines = (await state.relayLog()).split('\n').filter(Boolean);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('flight-rules is not installed');
  });

  it('reports the status flight-rules prints for the session that started the mission', async () => {
    fake = await FakeFlightRules.install(state.directory);
    await fake.prints(FakeFlightRules.snapshot());
    await MissionScenario.record({});

    await MissionScenario.relayThrough(
      () => ingest.missionsRoute.reports.length === 1,
    );

    expect(ingest.missionsRoute.reports).toHaveLength(1);
    expect(ingest.missionsRoute.reports[0]?.payload).toEqual({
      sessionId: 'session-a',
      harness: 'claude-code',
      repository: 'example-org/example-repo',
      scope: { kind: 'epic', id: '10' },
      status: FakeFlightRules.snapshot(),
    });
    expect(await fake.calls()).toHaveLength(1);
    expect((await fake.calls())[0]).toMatch(/ mission status epic 10$/);
  });

  it('reports a status with an unknown action and qualified ids as flight-rules prints it', async () => {
    fake = await FakeFlightRules.install(state.directory);
    await fake.printsText(FakeFlightRules.printedFutureStatus());
    await MissionScenario.record({});

    await MissionScenario.relayThrough(
      () => ingest.missionsRoute.reports.length === 1,
    );

    expect(ingest.missionsRoute.reports[0]?.payload.status).toEqual(
      FakeFlightRules.futureStatus(),
    );
  });

  it('still reports a status flight-rules printed before exiting non-zero on a cycle', async () => {
    fake = await FakeFlightRules.install(state.directory);
    const cyclic = { ...FakeFlightRules.snapshot(), cycles: [['1', '2', '1']] };
    await fake.prints(cyclic, 1);
    await MissionScenario.record({});

    await MissionScenario.relayThrough(
      () => ingest.missionsRoute.reports.length === 1,
    );

    expect(ingest.missionsRoute.reports[0]?.payload.status.cycles).toEqual([
      ['1', '2', '1'],
    ]);
  });
});

describe('mission status the relay drops', () => {
  it.each([
    ['output that is not JSON', 'unknown command: mission'],
    [
      'a status of another version',
      JSON.stringify({ ...FakeFlightRules.snapshot(), v: 2 }),
    ],
  ])('drops %s and logs it once', async (_name, stdout) => {
    fake = await FakeFlightRules.install(state.directory);
    await fake.printsText(stdout, 1);
    await MissionScenario.record({}, { sessionId: 'session-b', id: '11' });

    await MissionScenario.relayThrough(() =>
      MissionScenario.logged('MissionStatusUnreadableError'),
    );

    expect(ingest.missionsRoute.requests).toBe(0);
    expect(
      (await state.relayLog()).match(/MissionStatusUnreadableError/g),
    ).toHaveLength(1);
  });

  it('drops a status Mission Control answers with an error and logs it once', async () => {
    fake = await FakeFlightRules.install(state.directory);
    await fake.prints(FakeFlightRules.snapshot());
    ingest.missionsRoute.status = 500;
    await MissionScenario.record({});

    await MissionScenario.relayThrough(() =>
      MissionScenario.logged('MissionControlUnavailableError'),
    );

    expect(ingest.missionsRoute.requests).toBe(1);
    expect(
      (await state.relayLog()).match(/MissionControlUnavailableError/g),
    ).toHaveLength(1);
  });

  it('halts, as for any refused key, when Mission Control refuses the report', async () => {
    fake = await FakeFlightRules.install(state.directory);
    await fake.prints(FakeFlightRules.snapshot());
    ingest.missionsRoute.status = 403;
    await MissionScenario.record({});

    const running = TestRelay.start();
    await FakeTimers.fire(running, 1);
    await ingest.missionsRoute.untilRequests(1);
    await FakeTimers.untilTurnsPass(20);

    expect(await FakeTimers.runUntil(running)).toBe('halted');
    expect(await state.relayLog()).toContain('MissionControlRefusedKeyError');
  });
});

describe('mission status polling', () => {
  it('reads each mission once, from a session that has not ended', async () => {
    fake = await FakeFlightRules.install(state.directory);
    await fake.prints(FakeFlightRules.snapshot());
    await MissionScenario.record(
      {},
      { sessionId: 'session-dup' },
      { sessionId: 'session-over', id: '11' },
    );
    await state.run('session-end', {
      ...RecordedPayloads.for('session-end', {
        cwd: state.directory,
        transcriptPath: 'unused',
      }),
      session_id: 'session-over',
    });

    await MissionScenario.relayThrough(
      () => ingest.missionsRoute.reports.length === 1,
    );

    expect(
      (await fake.calls()).map((call) => call.split(' ').slice(1).join(' ')),
    ).toEqual(['mission status epic 10']);
  });

  it('delivers heartbeats and exits idle without waiting for a flight-rules that hangs', async () => {
    fake = await FakeFlightRules.install(state.directory);
    await fake.hangs();
    await MissionScenario.record({});
    await state.writeTurns(1);

    expect(await TestRelay.run()).toBe('drained');

    expect(ingest.seqs().length).toBeGreaterThan(0);
    expect(ingest.missionsRoute.requests).toBe(0);
  });
});

describe('mission status and the idle exit', () => {
  it('abandons a report Mission Control never answers instead of holding the relay open', async () => {
    fake = await FakeFlightRules.install(state.directory);
    await fake.prints(FakeFlightRules.snapshot());
    ingest.missionsRoute.hangs = true;
    await MissionScenario.record({});

    const running = TestRelay.start();
    await FakeTimers.fire(running, 1);
    await ingest.missionsRoute.untilRequests(1);

    expect(await FakeTimers.runUntil(running)).toBe('drained');
    await RealWait.until(
      () => ingest.missionsRoute.abandonedRequests === 1,
      'the relay to drop the unanswered report',
    );
    expect(await state.relayLog()).toBe('');
  });
});

describe('BestEffortMissionStatusRefresh', () => {
  it('starts a pass at most once per interval without waiting for it', async () => {
    const source = new CountingSource();
    await MissionScenario.record({});
    const refresh = MissionScenario.refresh(source);

    await refresh.refreshIfDue();
    await RealWait.until(
      () => ingest.missionsRoute.reports.length === 1,
      'the first report',
    );
    await refresh.refreshIfDue();
    vi.setSystemTime(Date.now() + 59_000);
    await refresh.refreshIfDue();
    await FakeTimers.untilTurnsPass(20);

    expect(source.reads).toBe(1);

    vi.setSystemTime(Date.now() + 2_000);
    await refresh.refreshIfDue();
    await RealWait.until(
      () => ingest.missionsRoute.reports.length === 2,
      'the second report',
    );

    expect(source.reads).toBe(2);
  });

  it('throws a refused key from the pass that found it on the next call', async () => {
    ingest.missionsRoute.status = 401;
    await MissionScenario.record({});
    const refresh = MissionScenario.refresh(new CountingSource());

    await refresh.refreshIfDue();
    await ingest.missionsRoute.untilRequests(1);
    await FakeTimers.untilTurnsPass(20);

    await expect(refresh.refreshIfDue()).rejects.toBeInstanceOf(
      MissionControlRefusedKeyError,
    );
  });
});
