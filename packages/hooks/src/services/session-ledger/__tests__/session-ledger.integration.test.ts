import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AsyncQuestionReplay } from '#src/__tests__/support/async-question-replay.js';
import {
  type CodexPayload,
  CodexFixtures,
} from '#src/__tests__/support/codex-fixtures.js';
import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { FileSessionLedger } from '#src/services/session-ledger/session-ledger.js';

const run = AsyncQuestionReplay.RUN;

let state: ScratchState;

beforeEach(() => {
  state = new ScratchState();
});

afterEach(async () => {
  await state.remove();
});

describe('FileSessionLedger with an async question that something other than a prompt ends', () => {
  const clearingEvents: [string, () => CodexPayload][] = [
    ['a failed turn', () => AsyncQuestionReplay.failedTurn()],
    [
      'a startup session start',
      () => AsyncQuestionReplay.sessionStartFrom('startup'),
    ],
    [
      'a clear session start',
      () => AsyncQuestionReplay.sessionStartFrom('clear'),
    ],
    ['a session end', () => AsyncQuestionReplay.event('session-end')],
  ];

  it.each(clearingEvents)(
    'reports the turn end as complete after %s',
    async (_name, clearing) => {
      const replay = [
        ...AsyncQuestionReplay.questionOpen(),
        clearing(),
        AsyncQuestionReplay.event('stop'),
      ];
      const beats = await state.replayCodex(run, replay);

      expect(beats.at(-1)).toMatchObject({ status: 'complete' });
      expect(beats.at(-1)?.question).toBeUndefined();
      expect(beats.filter((beat) => beat.question !== undefined)).toHaveLength(
        1,
      );
    },
  );

  it('skips the turn end for a session file written before deferred questions were stored', async () => {
    const sessionId = AsyncQuestionReplay.sessionId();
    await mkdir(state.config.sessionsDirectory, { recursive: true });
    await writeFile(
      path.join(
        state.config.sessionsDirectory,
        `${FileSessionLedger.fileStem(sessionId)}.json`,
      ),
      JSON.stringify({
        nextSeq: 3,
        agents: { '': 'question' },
        awaitingPrompt: [''],
      }),
    );

    const written = await state.run(
      'stop',
      AsyncQuestionReplay.event('stop').payload,
      undefined,
      'codex',
    );

    expect(written).toBeUndefined();
    expect(await state.heartbeats(sessionId)).toEqual([]);
  });
});

describe('FileSessionLedger with an async question and a session start that continues the session', () => {
  it.each(['compact', 'resume'])(
    'keeps the question through a %s session start and raises it again at the turn end',
    async (startSource) => {
      const replay = [
        ...AsyncQuestionReplay.questionOpen(),
        AsyncQuestionReplay.sessionStartFrom(startSource),
        AsyncQuestionReplay.event('stop'),
      ];
      const beats = await state.replayCodex(run, replay);

      expect(beats.at(-1)).toMatchObject({ status: 'question' });
      expect(beats.at(-1)?.question?.text).toBe('Which colour do you prefer?');
    },
  );
});

describe('FileSessionLedger with an async question and a resume session start', () => {
  it('writes the deferred question at the start, and nothing more at the turn end', async () => {
    const opened = await state.replayCodex(run, [
      ...AsyncQuestionReplay.questionOpen(),
    ]);
    const beats = await state.replayCodex(run, [
      AsyncQuestionReplay.sessionStartFrom('resume'),
    ]);

    expect(beats.length).toBe(opened.length + 1);
    expect(beats.at(-1)).toMatchObject({ status: 'question' });
    expect(beats.at(-1)?.question?.text).toBe('Which colour do you prefer?');

    const afterStop = await state.replayCodex(run, [
      AsyncQuestionReplay.event('stop'),
    ]);
    expect(afterStop.length).toBe(beats.length);
  });
});

describe('FileSessionLedger with a subagent that asks an async question', () => {
  const subagent = 'subagent-1';

  it("drops the subagent's question when it stops and keeps the main agent's", async () => {
    const sessionId = AsyncQuestionReplay.sessionId();
    await state.replayCodex(run, [
      ...AsyncQuestionReplay.questionOpen(),
      AsyncQuestionReplay.asSubagent(
        AsyncQuestionReplay.inSession(
          CodexFixtures.event('run1-subagent', 'subagent-start'),
        ),
        subagent,
      ),
      AsyncQuestionReplay.asSubagent(
        AsyncQuestionReplay.event('pre-tool-use'),
        subagent,
      ),
    ]);
    const whileAsking = await state.sessionState(sessionId);

    await state.replayCodex(run, [
      AsyncQuestionReplay.asSubagent(
        AsyncQuestionReplay.inSession(
          CodexFixtures.event('run1-subagent', 'subagent-stop'),
        ),
        subagent,
      ),
    ]);
    const afterStop = await state.sessionState(sessionId);

    expect(whileAsking.awaitingPrompt).toContain(subagent);
    expect(whileAsking.deferredQuestions).toHaveProperty(subagent);
    expect(afterStop.awaitingPrompt).toEqual(['']);
    expect(Object.keys(afterStop.deferredQuestions)).toEqual(['']);
  });
});
