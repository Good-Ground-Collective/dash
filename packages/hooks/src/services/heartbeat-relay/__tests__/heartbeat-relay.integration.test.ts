import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeIngest } from '#src/__tests__/support/fake-ingest.js';
import { FakeTimers } from '#src/__tests__/support/fake-timers.js';
import { RelayFixture } from '#src/__tests__/support/relay-fixture/relay-fixture.js';
import { RecordedPayloads } from '#src/__tests__/support/recorded-payloads.js';
import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { TestRelay } from '#src/__tests__/support/test-relay.js';
import { RelayHaltRecord } from '#src/services/relay-halt-record/relay-halt-record.js';
import { RelayLock } from '#src/services/relay-lock/relay-lock.js';
import { OutboxDelivery } from '#src/services/outbox-delivery/outbox-delivery.js';
import { RelayCursorStore } from '#src/services/relay-cursor-store/relay-cursor-store.js';
import { FileSessionLedger } from '#src/services/session-ledger/session-ledger.js';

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

describe('OutboxHeartbeatRelay beside the bench daemon service', () => {
  const cursorOf = async () =>
    RelayCursorStore.load(
      state.config.relayCursorsDirectory,
      FileSessionLedger.fileStem(RecordedPayloads.SESSION_ID),
    );

  it('sends nothing while the bench daemon service is installed', async () => {
    await state.writeTurns(1);
    await state.installBenchService();

    expect(await TestRelay.run()).toBe('deferred');

    expect(ingest.requests).toBe(0);
    expect(await TestRelay.exists(state.config.relayPidPath)).toBe(false);
  });

  it('sends as before once the bench daemon service is uninstalled', async () => {
    await state.writeTurns(1);
    await state.installBenchService();
    await TestRelay.run();
    await state.uninstallBenchService();

    expect(await TestRelay.run()).toBe('drained');

    expect(ingest.seqs()).toEqual(TestRelay.seqsUpTo(2));
  });

  it('stops a running relay when the service is installed, after the batch in flight is saved', async () => {
    await state.writeTurns(1);
    const running = TestRelay.start();
    await FakeTimers.fire(running, 2);
    const sentBefore = ingest.seqs();
    await state.installBenchService();
    await state.writeTurns(1);

    expect(await FakeTimers.runUntil(running)).toBe('deferred');

    expect(sentBefore).toEqual(TestRelay.seqsUpTo(2));
    expect(ingest.seqs()).toEqual(sentBefore);
    expect((await cursorOf()).ackedSeq).toBe(1);
    expect(await TestRelay.exists(state.config.relayPidPath)).toBe(false);
  });
});

describe('OutboxHeartbeatRelay handing over to a waiting bench daemon', () => {
  const cursorOf = async () =>
    RelayCursorStore.load(
      state.config.relayCursorsDirectory,
      FileSessionLedger.fileStem(RecordedPayloads.SESSION_ID),
    );

  it('hands over within one poll of a takeover request while new lines arrive on every poll, leaving a saved cursor', async () => {
    const deliverAll = OutboxDelivery.prototype.deliverAll;
    const polls = vi
      .spyOn(OutboxDelivery.prototype, 'deliverAll')
      .mockImplementation(async function (this: OutboxDelivery) {
        const sent = await deliverAll.call(this);
        await state.writeTurns(1);
        if (polls.mock.calls.length === 4) {
          await writeFile(state.config.relayTakeoverPath, String(process.ppid));
        }
        return sent;
      });

    expect(await TestRelay.run()).toBe('deferred');

    const written = await state.heartbeats(RecordedPayloads.SESSION_ID);
    expect(polls).toHaveBeenCalledTimes(4);
    expect(ingest.seqs()).toEqual(TestRelay.seqsUpTo(6));
    expect(written.length).toBeGreaterThan(ingest.seqs().length);
    expect((await cursorOf()).ackedSeq).toBe(5);
    expect(await TestRelay.exists(state.config.relayPidPath)).toBe(false);
  });

  it('does not start sending while a takeover is requested', async () => {
    await state.writeTurns(1);
    await writeFile(state.config.relayTakeoverPath, String(process.ppid));

    expect(await TestRelay.run()).toBe('deferred');

    expect(ingest.requests).toBe(0);
  });
});

describe('FakeTimers.runUntil', () => {
  it('keeps fake time still while the relay waits on a slow Mission Control', async () => {
    await state.writeTurns(1);
    ingest.holdResponses();
    const startedAt = Date.now();

    const running = FakeTimers.runUntil(TestRelay.start());
    await ingest.untilRequestHeld();
    await FakeTimers.untilTurnsPass(20);
    expect(Date.now()).toBe(startedAt);
    ingest.releaseResponses();

    expect(await running).toBe('drained');
    expect(ingest.requests).toBe(1);
    expect(ingest.seqs()).toEqual(TestRelay.seqsUpTo(2));
  });
});

describe('OutboxHeartbeatRelay mailbox delivery', () => {
  it('delivers mailbox envelopes and heartbeats in one run and deletes the files', async () => {
    await state.writeTurns(1);
    const file = await state.writeEnvelope('session-aaa', 'q-1');

    expect(await TestRelay.run()).toBe('drained');

    expect(ingest.mailboxIds).toEqual(['q-1']);
    expect(ingest.seqs()).toEqual(TestRelay.seqsUpTo(2));
    expect(await TestRelay.exists(file)).toBe(false);
  });

  it('sets aside an unreadable entry, logs it and still drains', async () => {
    const good = await state.writeEnvelope('session-aaa', 'q-1');
    const directory = path.join(path.dirname(good), 'q-dir.json');
    await mkdir(directory);

    expect(await TestRelay.run()).toBe('drained');

    expect(await readdir(path.dirname(good))).toEqual(['.q-dir.json.bad']);
    expect(ingest.mailboxIds).toEqual(['q-1']);
    expect(await state.relayLog()).toContain('UnreadableMailboxFileError');
  });

  it('delivers an envelope written while the relay was already idling', async () => {
    const running = TestRelay.start();
    await FakeTimers.fire(running, 1);

    await state.writeEnvelope('session-aaa', 'q-late');

    expect(await FakeTimers.runUntil(running)).toBe('drained');
    expect(ingest.mailboxIds).toEqual(['q-late']);
  });

  it('keeps the files through an outage, backs off, and delivers them once Mission Control returns', async () => {
    const file = await state.writeEnvelope('session-aaa', 'q-1');
    ingest.mailboxStatus = 503;
    vi.spyOn(Math, 'random').mockReturnValue(1);
    const backoffSpy = TestRelay.spyOnBackoff();

    const running = TestRelay.start();
    await FakeTimers.fire(running, 3);
    const backoffs = backoffSpy.mock.results.map((result) => result.value);
    expect(await TestRelay.exists(file)).toBe(true);
    ingest.mailboxStatus = undefined;

    expect(await FakeTimers.runUntil(running)).toBe('drained');
    expect(backoffs).toEqual([10, 20]);
    expect(ingest.mailboxIds).toEqual(['q-1']);
    expect(await TestRelay.exists(file)).toBe(false);
    expect(
      (await state.relayLog()).match(/MissionControlUnavailableError/g),
    ).toHaveLength(1);
  });
});

describe('OutboxHeartbeatRelay mailbox delivery stand-down', () => {
  it('halts on a refused key and keeps the files', async () => {
    ingest.mode = 'refuse';
    const file = await state.writeEnvelope('session-aaa', 'q-1');

    expect(await TestRelay.run()).toBe('halted');

    expect(await TestRelay.exists(file)).toBe(true);
    expect(
      RelayHaltRecord.isHalted(
        state.config.relayHaltPath,
        state.relayConfig(ingest.url).fingerprint,
      ),
    ).toBe(true);
  });

  it('stays down on a machine whose bench daemon service is installed', async () => {
    await state.installBenchService();
    const file = await state.writeEnvelope('session-aaa', 'q-1');

    expect(await TestRelay.run()).toBe('deferred');

    expect(ingest.requests).toBe(0);
    expect(await TestRelay.exists(file)).toBe(true);
  });

  it('delivers an envelope written while it was exiting, after letting go of the lock', async () => {
    const file = await state.writeEnvelope('session-aaa', 'q-1');
    const release = RelayLock.prototype.release;
    vi.spyOn(RelayLock.prototype, 'release').mockImplementationOnce(
      async function (this: RelayLock) {
        await state.writeEnvelope('session-aaa', 'q-2');
        return release.call(this);
      },
    );

    expect(await TestRelay.run()).toBe('drained');

    expect(ingest.mailboxIds).toEqual(['q-1', 'q-2']);
    expect(await TestRelay.exists(file)).toBe(false);
  });
});

describe('OutboxHeartbeatRelay answers', () => {
  it('writes an answer to the inbox, acknowledges it, closes the question and then exits', async () => {
    const answerFile = await RelayFixture.openQuestion();
    ingest.inboxRoute.answers = [RelayFixture.answer()];

    expect(await TestRelay.run()).toBe('drained');

    expect(
      JSON.parse(await readFile(answerFile, 'utf8')).payload,
    ).toMatchObject({ questionId: RelayFixture.QUESTION, outcome: 'answered' });
    expect(ingest.inboxRoute.ackBatches).toEqual([[RelayFixture.QUESTION]]);
    expect(await RelayFixture.openQuestions()).toEqual([]);
  });
});

describe('OutboxHeartbeatRelay idle exit with an open question', () => {
  it('stays running, and fetches the answer that arrives later', async () => {
    const answerFile = await RelayFixture.openQuestion();

    const running = TestRelay.start();
    await FakeTimers.fire(running, 40);
    expect(await TestRelay.exists(state.config.relayPidPath)).toBe(true);
    expect(ingest.inboxRoute.polls).toBeGreaterThan(0);
    expect(await TestRelay.exists(answerFile)).toBe(false);

    ingest.inboxRoute.answers = [RelayFixture.answer()];

    expect(await FakeTimers.runUntil(running)).toBe('drained');
    expect(await TestRelay.exists(answerFile)).toBe(true);
    expect(ingest.inboxRoute.acked).toEqual([RelayFixture.QUESTION]);
  });

  it('does not exit idle while only an acknowledgement is owed, and exits once it is confirmed', async () => {
    await RelayFixture.owePendingAck();
    const confirming = RelayFixture.confirmNothing();
    const running = TestRelay.start();
    await FakeTimers.fire(running, 40);
    expect(await TestRelay.exists(state.config.relayPidPath)).toBe(true);
    confirming.mockRestore();

    expect(await FakeTimers.runUntil(running)).toBe('drained');
    expect(await RelayFixture.pendingAckIds()).toEqual([]);
  });

  it('keeps the question open across a relay restart and still fetches its answer', async () => {
    const answerFile = await RelayFixture.openQuestion();
    const first = TestRelay.start();
    await FakeTimers.fire(first, 3);
    await state.installBenchService();
    expect(await FakeTimers.runUntil(first)).toBe('deferred');
    await state.uninstallBenchService();
    expect(await RelayFixture.openQuestions()).toEqual([RelayFixture.QUESTION]);
    ingest.inboxRoute.answers = [RelayFixture.answer()];

    expect(await TestRelay.run()).toBe('drained');

    expect(await TestRelay.exists(answerFile)).toBe(true);
  });

  it('still stops on a refused key', async () => {
    await RelayFixture.openQuestion();
    const running = TestRelay.start();
    await FakeTimers.fire(running, 3);

    ingest.mode = 'refuse';

    expect(await FakeTimers.runUntil(running)).toBe('halted');
  });

  it('still hands over to the bench daemon', async () => {
    await RelayFixture.openQuestion();
    const running = TestRelay.start();
    await FakeTimers.fire(running, 3);

    await state.installBenchService();

    expect(await FakeTimers.runUntil(running)).toBe('deferred');
  });
});

describe('OutboxHeartbeatRelay presence', () => {
  it('caches the flag, asks again with the ETag it was given and follows a change', async () => {
    ingest.setAway(true);
    await RelayFixture.openQuestion();
    const running = TestRelay.start();
    await FakeTimers.fire(running, 20);

    expect(ingest.presenceRoute.requests[0]).toBeUndefined();
    expect(ingest.presenceRoute.requests[1]).toMatch(/^"presence-/);
    expect(await RelayFixture.awayCache()).toMatchObject({
      away: true,
      updatedAt: '2026-12-04T10:00:00.000Z',
    });

    ingest.setAway(false);
    await FakeTimers.fire(running, 20);
    expect(await RelayFixture.awayCache()).toMatchObject({ away: false });

    ingest.inboxRoute.answers = [RelayFixture.answer()];
    expect(await FakeTimers.runUntil(running)).toBe('drained');
  });

  it('polls presence and the inbox with no question open', async () => {
    expect(await TestRelay.run()).toBe('drained');

    expect(ingest.presenceRoute.requests.length).toBeGreaterThan(0);
    expect(ingest.inboxRoute.polls).toBeGreaterThan(0);
    expect(await RelayFixture.awayCache()).toMatchObject({ away: false });
  });
});

describe('OutboxHeartbeatRelay losing relay.pid', () => {
  it('stops within a pass, leaving the other relay pid file and the open questions alone', async () => {
    await RelayFixture.openQuestion();
    const running = TestRelay.start();
    await FakeTimers.fire(running, 3);
    const questionsBefore = await readFile(
      state.config.openQuestionsPath,
      'utf8',
    );
    await writeFile(state.config.relayPidPath, String(process.ppid));

    expect(await FakeTimers.runUntil(running)).toBe('busy');

    expect(await readFile(state.config.relayPidPath, 'utf8')).toBe(
      String(process.ppid),
    );
    expect(await readFile(state.config.openQuestionsPath, 'utf8')).toBe(
      questionsBefore,
    );
  });
});
