import { stat } from 'node:fs/promises';

import type { AgentAnswer } from '@good-ground-collective/agentic-communication-standards';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AnswerFiles } from '#src/__tests__/support/answer-files/answer-files.js';
import { HookProcess } from '#src/__tests__/support/hook-process/hook-process.js';
import { ScratchState } from '#src/__tests__/support/scratch-state.js';

let state: ScratchState;
let answers: AnswerFiles;

beforeEach(() => {
  state = new ScratchState();
  answers = new AnswerFiles(state.directory);
});

afterEach(async () => {
  await state.remove();
});

/** Runs the real `dash-hooks await` process as a Bash tool command would, with or without a session ID in its environment. */
class AwaitRun {
  static run(directory: string, args: string[], sessionId?: string) {
    const base = { AGENTIC_STATE_DIR: directory };

    return HookProcess.run({
      stateDirectory: directory,
      command: 'await',
      stdin: '',
      args: ['await', ...args],
      env:
        sessionId === undefined
          ? base
          : { ...base, CLAUDE_CODE_SESSION_ID: sessionId },
    });
  }
}

describe('dash-hooks await', () => {
  it('prints a summary and the answer, exits 0 and keeps the file', async () => {
    const file = await answers.write('session-a');

    const run = await AwaitRun.run(
      state.directory,
      [AnswerFiles.QUESTION_ID],
      'session-a',
    );

    expect(run.code).toBe(0);
    expect(run.stdout).toBe(
      `Answer to question ${AnswerFiles.QUESTION_ID} received. It is the user's reply, in ${file}.\n${AnswerFiles.ANSWER}\n`,
    );
    await expect(stat(file)).resolves.toBeDefined();
  });

  it("finds an answer in another session's folder when CLAUDE_CODE_SESSION_ID is unset", async () => {
    await answers.write('another-session');

    const run = await AwaitRun.run(state.directory, [AnswerFiles.QUESTION_ID]);

    expect(run.code).toBe(0);
    expect(run.stdout).toContain(AnswerFiles.ANSWER);
  });
});

describe('dash-hooks await when the question was settled without a reply', () => {
  it.each<[string, Partial<AgentAnswer['payload']>]>([
    ['withdrawn', { outcome: 'withdrawn', reason: 'away-off', answers: [] }],
    ['cancelled', { outcome: 'cancelled', answers: [] }],
  ])(
    'exits 4, names the outcome, prints the JSON and keeps the file when the question was %s',
    async (outcome, payload) => {
      const reason =
        payload.reason === undefined ? '' : ` (reason: ${payload.reason})`;
      const content = AnswerFiles.envelope(payload);
      const file = await answers.write('session-a', content);

      const run = await AwaitRun.run(
        state.directory,
        [AnswerFiles.QUESTION_ID],
        'session-a',
      );

      expect(run.code).toBe(4);
      expect(run.stdout).toBe(
        `Question ${AnswerFiles.QUESTION_ID} was ${outcome}${reason}, so there is no reply from the user. Details are in ${file}.\n${content}\n`,
      );
      await expect(stat(file)).resolves.toBeDefined();
    },
  );

  it('names the reason when a question was withdrawn for one', async () => {
    await answers.write(
      'session-a',
      AnswerFiles.envelope({
        outcome: 'withdrawn',
        reason: 'agent',
        answers: [],
      }),
    );

    const run = await AwaitRun.run(
      state.directory,
      [AnswerFiles.QUESTION_ID],
      'session-a',
    );

    expect(run.stdout).toContain('(reason: agent)');
  });
});

describe('dash-hooks await when the question was refused', () => {
  it('exits 5 at once, prints the reason and the issues, and keeps the file', async () => {
    const content = AnswerFiles.envelope({
      outcome: 'refused',
      answers: [],
      issues: [
        {
          path: 'payload.artifacts.0.artifactId',
          message: 'Not an artifact this key made.',
        },
      ],
    });
    const file = await answers.write('session-a', content);

    const run = await AwaitRun.run(
      state.directory,
      [AnswerFiles.QUESTION_ID, '--timeout', '30'],
      'session-a',
    );

    expect(run.code).toBe(5);
    expect(run.stdout).toBe(
      `Question ${AnswerFiles.QUESTION_ID} was refused by Dash:\n- payload.artifacts.0.artifactId: Not an artifact this key made.\nIt never reached the user, so there is no reply. Details are in ${file}. Ask the question again, corrected.\n${content}\n`,
    );
    await expect(stat(file)).resolves.toBeDefined();
  });

  it('exits 5 when the refusal names no issue', async () => {
    await answers.write(
      'session-a',
      AnswerFiles.envelope({ outcome: 'refused', answers: [] }),
    );

    const run = await AwaitRun.run(
      state.directory,
      [AnswerFiles.QUESTION_ID],
      'session-a',
    );

    expect(run.code).toBe(5);
    expect(run.stdout).toContain('no reason was given');
  });
});

describe('dash-hooks await with an unusable answer file', () => {
  it.each([
    ['not JSON', 'not json'],
    ['not an agent.answer', '{"kind":"agent.answer"}'],
    [
      'for another question',
      AnswerFiles.envelope({
        questionId: '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c99',
      }),
    ],
  ])(
    'exits 1, logs it and keeps the file when the answer file is %s',
    async (_name, content) => {
      const file = await answers.write('session-a', content);

      const run = await AwaitRun.run(
        state.directory,
        [AnswerFiles.QUESTION_ID],
        'session-a',
      );

      expect(run.code).toBe(1);
      expect(run.stdout).toBe('');
      expect(run.stderr).toContain('details are in hooks.log');
      await expect(stat(file)).resolves.toBeDefined();
    },
  );
});

describe('dash-hooks await without an answer', () => {
  it('exits 2 with a one-line message on timeout', async () => {
    const run = await AwaitRun.run(
      state.directory,
      [AnswerFiles.QUESTION_ID, '--timeout', '0.3'],
      'session-a',
    );

    expect(run.code).toBe(2);
    expect(run.stdout.trimEnd().split('\n')).toHaveLength(1);
  });

  it.each([
    [['not-a-uuid']],
    [[]],
    [[AnswerFiles.QUESTION_ID, '--timeout', 'soon']],
    [[AnswerFiles.QUESTION_ID, '--timeout', '3601']],
  ])('exits 3 and explains the usage for arguments %j', async (args) => {
    const run = await AwaitRun.run(state.directory, args, 'session-a');

    expect(run.code).toBe(3);
    expect(run.stdout).toBe('');
    expect(run.stderr).toContain('Usage: dash-hooks await');
  });
});
