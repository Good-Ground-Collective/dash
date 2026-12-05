import { readFile, readdir, writeFile } from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import type { DeliveredEnvelope } from '#src/services/open-questions/delivered-envelope.js';
import { openQuestionLifetimeMs } from '#src/services/open-questions/open-question-lifetime.js';
import { FileOpenQuestions } from '#src/services/open-questions/open-questions.js';

let state: ScratchState;

beforeEach(() => {
  state = new ScratchState();
});

afterEach(async () => {
  await state.remove();
});

class QuestionsFixture {
  static readonly FIRST = '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c55';
  static readonly SECOND = '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c56';

  static questions(): FileOpenQuestions {
    return new FileOpenQuestions({ filePath: state.config.openQuestionsPath });
  }

  static asked(id: string): DeliveredEnvelope {
    return { kind: 'agent.question', id };
  }
}

describe('FileOpenQuestions', () => {
  it('opens a question for a delivered agent.question and survives a restart', async () => {
    const questions = QuestionsFixture.questions();
    questions.noteDelivered(QuestionsFixture.asked(QuestionsFixture.FIRST));
    questions.noteDelivered(QuestionsFixture.asked(QuestionsFixture.FIRST));
    questions.noteDelivered(QuestionsFixture.asked(QuestionsFixture.SECOND));
    await questions.save();

    const restarted = QuestionsFixture.questions();
    await restarted.load();

    expect(restarted.size).toBe(2);
    expect(await readdir(state.directory)).toEqual([
      'relay-open-questions.json',
    ]);
  });

  it('closes a question when the agent delivers its own agent.answer', () => {
    const questions = QuestionsFixture.questions();
    questions.noteDelivered(QuestionsFixture.asked(QuestionsFixture.FIRST));

    questions.noteDelivered({
      kind: 'agent.answer',
      payload: { questionId: QuestionsFixture.FIRST },
    });

    expect(questions.size).toBe(0);
  });

  it('writes only when something changed', async () => {
    const questions = QuestionsFixture.questions();

    await questions.save();

    expect(await readdir(state.directory)).toEqual([]);

    questions.noteDelivered(QuestionsFixture.asked(QuestionsFixture.FIRST));
    await questions.save();
    questions.settle(QuestionsFixture.FIRST);
    await questions.save();

    expect(
      JSON.parse(await readFile(state.config.openQuestionsPath, 'utf8')),
    ).toEqual({ questionIds: [], pendingAckIds: [], openedAtMs: {} });
  });

  it('starts empty from a damaged file', async () => {
    await writeFile(state.config.openQuestionsPath, '{"questionIds": 7');
    const questions = QuestionsFixture.questions();

    await questions.load();

    expect(questions.size).toBe(0);
    expect(questions.pendingAckSize).toBe(0);
  });
});

describe('FileOpenQuestions expiry', () => {
  const lifetimeMs = openQuestionLifetimeMs;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-04T10:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('drops a question open past the await timeout plus margin and keeps a newer one', async () => {
    const questions = QuestionsFixture.questions();
    questions.noteDelivered(QuestionsFixture.asked(QuestionsFixture.FIRST));
    vi.advanceTimersByTime(60_000);
    questions.noteDelivered(QuestionsFixture.asked(QuestionsFixture.SECOND));

    vi.advanceTimersByTime(lifetimeMs - 60_000);
    expect(questions.expire()).toEqual([]);

    vi.advanceTimersByTime(1);
    expect(questions.expire()).toEqual([QuestionsFixture.FIRST]);
    expect(questions.size).toBe(1);

    await questions.save();
    expect(
      JSON.parse(await readFile(state.config.openQuestionsPath, 'utf8'))
        .questionIds,
    ).toEqual([QuestionsFixture.SECOND]);
  });

  it('remembers when a question opened across a restart', async () => {
    const questions = QuestionsFixture.questions();
    questions.noteDelivered(QuestionsFixture.asked(QuestionsFixture.FIRST));
    await questions.save();
    vi.advanceTimersByTime(lifetimeMs + 1);

    const restarted = QuestionsFixture.questions();
    await restarted.load();

    expect(restarted.expire()).toEqual([QuestionsFixture.FIRST]);
  });
});

describe('FileOpenQuestions expiry with a file that has no timestamps', () => {
  const lifetimeMs = openQuestionLifetimeMs;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-04T10:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('counts a question from a file with no timestamps as opened when it was loaded', async () => {
    await writeFile(
      state.config.openQuestionsPath,
      JSON.stringify({
        questionIds: [QuestionsFixture.FIRST],
        pendingAckIds: [],
      }),
    );
    const questions = QuestionsFixture.questions();
    await questions.load();

    vi.advanceTimersByTime(lifetimeMs);
    expect(questions.expire()).toEqual([]);

    vi.advanceTimersByTime(1);
    expect(questions.expire()).toEqual([QuestionsFixture.FIRST]);
  });

  it('saves the load time of a question with no timestamp so a reload keeps it', async () => {
    await writeFile(
      state.config.openQuestionsPath,
      JSON.stringify({
        questionIds: [QuestionsFixture.FIRST],
        pendingAckIds: [],
      }),
    );
    const questions = QuestionsFixture.questions();
    await questions.load();
    await questions.save();
    vi.advanceTimersByTime(lifetimeMs + 1);

    const reloaded = QuestionsFixture.questions();
    await reloaded.load();

    expect(reloaded.expire()).toEqual([QuestionsFixture.FIRST]);
  });
});

describe('FileOpenQuestions pending acknowledgements', () => {
  it('moves a question, open or not, to pending acknowledgement and keeps it across a restart until dropped', async () => {
    const questions = QuestionsFixture.questions();
    questions.noteDelivered({
      kind: 'agent.question',
      id: QuestionsFixture.FIRST,
    });
    questions.moveToPendingAck(QuestionsFixture.FIRST);
    questions.moveToPendingAck(QuestionsFixture.SECOND);
    await questions.save();

    const restarted = QuestionsFixture.questions();
    await restarted.load();

    expect(restarted.size).toBe(0);
    expect(restarted.pendingAckIds).toEqual([
      QuestionsFixture.FIRST,
      QuestionsFixture.SECOND,
    ]);

    restarted.dropPendingAck([QuestionsFixture.FIRST]);
    await restarted.save();

    expect(
      JSON.parse(await readFile(state.config.openQuestionsPath, 'utf8')),
    ).toEqual({
      questionIds: [],
      pendingAckIds: [QuestionsFixture.SECOND],
      openedAtMs: {},
    });
  });

  it('loads an old-shape file with nothing pending', async () => {
    await writeFile(
      state.config.openQuestionsPath,
      JSON.stringify({ questionIds: [QuestionsFixture.FIRST] }),
    );
    const questions = QuestionsFixture.questions();

    await questions.load();

    expect(questions.size).toBe(1);
    expect(questions.pendingAckSize).toBe(0);
  });

  it('starts with nothing pending from a damaged file', async () => {
    await writeFile(
      state.config.openQuestionsPath,
      '{"questionIds": [], "pendingAckIds": 7',
    );
    const questions = QuestionsFixture.questions();

    await questions.load();

    expect(questions.size).toBe(0);
    expect(questions.pendingAckSize).toBe(0);
  });
});
