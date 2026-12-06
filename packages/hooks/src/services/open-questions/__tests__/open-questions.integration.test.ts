import { writeFile } from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeIngest } from '#src/__tests__/support/fake-ingest.js';
import { FakeTimers } from '#src/__tests__/support/fake-timers.js';
import { RelayFixture } from '#src/__tests__/support/relay-fixture/relay-fixture.js';
import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { TestRelay } from '#src/__tests__/support/test-relay.js';
import { openQuestionLifetimeMs } from '#src/services/open-questions/open-question-lifetime.js';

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

describe('OutboxHeartbeatRelay expiring questions nobody waits on', () => {
  const staleMs = openQuestionLifetimeMs + 1;
  const otherQuestion = '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c77';

  it('drops and logs a stale question, still polls the inbox and takes its idle exit', async () => {
    await RelayFixture.saveOpenQuestionsAged({
      [RelayFixture.QUESTION]: staleMs,
    });

    expect(await TestRelay.run()).toBe('drained');

    expect(ingest.inboxRoute.polls).toBeGreaterThan(0);
    expect(await RelayFixture.openQuestions()).toEqual([]);
    expect(await state.relayLog()).toContain(
      `OpenQuestionExpiredError: Question ${RelayFixture.QUESTION} dropped`,
    );
  });

  it('keeps a question within the await timeout open', async () => {
    await RelayFixture.saveOpenQuestionsAged({
      [RelayFixture.QUESTION]: staleMs - 60_000,
    });
    const running = TestRelay.start();
    await FakeTimers.fire(running, 3);

    expect(await RelayFixture.openQuestions()).toEqual([RelayFixture.QUESTION]);
    expect(await TestRelay.exists(state.config.relayPidPath)).toBe(true);

    await state.installBenchService();
    expect(await FakeTimers.runUntil(running)).toBe('deferred');
  });

  it('still writes and acknowledges the answer to an expired question', async () => {
    const mailbox = await state.createSession(RelayFixture.SESSION);
    const answerFile = mailbox.answerFile(RelayFixture.QUESTION);
    await RelayFixture.saveOpenQuestionsAged({
      [RelayFixture.QUESTION]: staleMs,
      [otherQuestion]: 0,
    });
    const running = TestRelay.start();
    await FakeTimers.fire(running, 3);
    expect(await RelayFixture.openQuestions()).toEqual([otherQuestion]);
    expect(await TestRelay.exists(answerFile)).toBe(false);

    ingest.inboxRoute.answers = [RelayFixture.answer()];
    await FakeTimers.fire(running, 6);

    expect(await TestRelay.exists(answerFile)).toBe(true);
    expect(ingest.inboxRoute.acked).toEqual([RelayFixture.QUESTION]);

    await state.installBenchService();
    expect(await FakeTimers.runUntil(running)).toBe('deferred');
  });

  it('treats a question saved with no timestamp as opened when the relay started', async () => {
    await writeFile(
      state.config.openQuestionsPath,
      JSON.stringify({
        questionIds: [RelayFixture.QUESTION],
        pendingAckIds: [],
      }),
    );
    const running = TestRelay.start();
    await FakeTimers.fire(running, 3);

    expect(await RelayFixture.openQuestions()).toEqual([RelayFixture.QUESTION]);

    await state.installBenchService();
    expect(await FakeTimers.runUntil(running)).toBe('deferred');
  });
});
