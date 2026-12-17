import { copyFile, readFile, writeFile } from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeIngest } from '#src/__tests__/support/fake-ingest.js';
import { FakeTimers } from '#src/__tests__/support/fake-timers.js';
import { RelayFixture } from '#src/__tests__/support/relay-fixture/relay-fixture.js';
import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { TestRelay } from '#src/__tests__/support/test-relay.js';
import type { DeliveredEnvelope } from '#src/services/open-questions/delivered-envelope.js';
import {
  awaitVerdictLifetimeMs,
  openQuestionLifetimeMs,
} from '#src/services/open-questions/open-question-lifetime.js';
import { FileOpenQuestions } from '#src/services/open-questions/open-questions.js';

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

interface SavedState {
  questionIds: string[];
  pendingAckIds: string[];
  openedAtMs: Record<string, number>;
  awaitingVerdicts?: Record<string, number>;
}

class VerdictFixture {
  static readonly QUESTION = '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c55';
  static readonly ARTIFACT = '2d8b4c5a-7e3f-4a0c-9b49-5f6e7d8c9a03';
  static readonly KEY = `${VerdictFixture.ARTIFACT}.v2`;

  static questions(): FileOpenQuestions {
    return new FileOpenQuestions({ filePath: state.config.openQuestionsPath });
  }

  static published(): DeliveredEnvelope {
    return {
      kind: 'agent.artifact',
      payload: { artifactId: VerdictFixture.ARTIFACT, version: 2 },
    };
  }

  static async saved(): Promise<SavedState> {
    return JSON.parse(await readFile(state.config.openQuestionsPath, 'utf8'));
  }
}

describe('FileOpenQuestions awaiting verdicts', () => {
  beforeEach(() => {
    vi.setSystemTime(new Date('2026-12-04T10:00:00Z'));
  });

  it('awaits the verdict of a delivered agent.artifact for two minutes, no longer', () => {
    const questions = VerdictFixture.questions();
    questions.noteDelivered(VerdictFixture.published());
    expect(questions.awaitingVerdictSize).toBe(1);

    vi.advanceTimersByTime(awaitVerdictLifetimeMs);
    expect(questions.expire()).toEqual([]);
    expect(questions.awaitingVerdictSize).toBe(1);

    vi.advanceTimersByTime(1);
    expect(questions.expire()).toEqual([]);
    expect(questions.awaitingVerdictSize).toBe(0);
  });

  it('keeps the first time an artifact version was awaited', () => {
    const questions = VerdictFixture.questions();
    questions.noteDelivered(VerdictFixture.published());

    vi.advanceTimersByTime(awaitVerdictLifetimeMs - 1_000);
    questions.noteDelivered(VerdictFixture.published());
    vi.advanceTimersByTime(2_000);
    questions.expire();

    expect(questions.awaitingVerdictSize).toBe(0);
  });
});

describe('FileOpenQuestions ending the wait for a verdict', () => {
  beforeEach(() => {
    vi.setSystemTime(new Date('2026-12-04T10:00:00Z'));
  });

  it('ends the wait for a refused artifact and leaves questions alone', () => {
    const questions = VerdictFixture.questions();
    questions.noteDelivered({
      kind: 'agent.question',
      id: VerdictFixture.QUESTION,
    });
    questions.noteDelivered(VerdictFixture.published());

    questions.artifactRefused(VerdictFixture.KEY);

    expect(questions.awaitingVerdictSize).toBe(0);
    expect(questions.size).toBe(1);
  });

  it('ends the wait when the verdict arrives and leaves questions alone', () => {
    const questions = VerdictFixture.questions();
    questions.noteDelivered({
      kind: 'agent.question',
      id: VerdictFixture.QUESTION,
    });
    questions.noteDelivered(VerdictFixture.published());

    questions.verdictArrived(VerdictFixture.KEY);

    expect(questions.awaitingVerdictSize).toBe(0);
    expect(questions.size).toBe(1);
  });
});

describe('FileOpenQuestions saving awaited verdicts', () => {
  beforeEach(() => {
    vi.setSystemTime(new Date('2026-12-04T10:00:00Z'));
  });

  it('keeps awaited artifacts across a restart and leaves the map out of the file once none is awaited', async () => {
    const questions = VerdictFixture.questions();
    questions.noteDelivered(VerdictFixture.published());
    await questions.save();
    expect(await VerdictFixture.saved()).toEqual({
      questionIds: [],
      pendingAckIds: [],
      openedAtMs: {},
      awaitingVerdicts: { [VerdictFixture.KEY]: Date.now() },
    });

    const restarted = VerdictFixture.questions();
    await restarted.load();
    expect(restarted.awaitingVerdictSize).toBe(1);

    restarted.verdictArrived(VerdictFixture.KEY);
    await restarted.save();
    expect(await VerdictFixture.saved()).toEqual({
      questionIds: [],
      pendingAckIds: [],
      openedAtMs: {},
    });
  });

  it('skips a verdict key that is not an artifact version and keeps the rest of the file', async () => {
    await writeFile(
      state.config.openQuestionsPath,
      JSON.stringify({
        questionIds: [VerdictFixture.QUESTION],
        pendingAckIds: [],
        awaitingVerdicts: { 'not-an-artifact.v1': Date.now() },
      }),
    );
    const questions = VerdictFixture.questions();

    await questions.load();

    expect(questions.awaitingVerdictSize).toBe(0);
    expect(questions.size).toBe(1);
  });
});

describe('FileOpenQuestions reading the state file the bench daemon keeps', () => {
  it('reads the shared sample, drops the verdict awaited for three minutes and writes the rest as the daemon does', async () => {
    vi.setSystemTime(1_796_385_600_000);
    await copyFile(
      new URL(
        '../../../../../standards/fixtures/mailbox/relay-open-questions.json',
        import.meta.url,
      ),
      state.config.openQuestionsPath,
    );
    const questions = VerdictFixture.questions();
    await questions.load();

    expect(questions.expire()).toEqual([]);
    expect(questions.pendingAckIds).toEqual([
      '1c7a3b4f-6d2e-4f9b-8a38-4e5d6c7b8f92',
    ]);
    await questions.save();

    expect(await VerdictFixture.saved()).toEqual({
      questionIds: ['0b6f2a3e-5c1d-4e8a-9f27-3d4c5b6a7e81'],
      pendingAckIds: ['1c7a3b4f-6d2e-4f9b-8a38-4e5d6c7b8f92'],
      openedAtMs: { '0b6f2a3e-5c1d-4e8a-9f27-3d4c5b6a7e81': 1_796_385_000_000 },
      awaitingVerdicts: {
        '2d8b4c5a-7e3f-4a0c-9b49-5f6e7d8c9a03.v2': 1_796_385_540_000,
      },
    });
  });
});
