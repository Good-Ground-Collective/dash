import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  BenchTasksHarness,
  type PairedBench,
} from '#src/tasks/__tests__/support/bench/bench-tasks-harness.ts';
import { SessionOptionReports } from '#src/tasks/__tests__/support/chat/session-option-reports.ts';
import { founding } from '#src/tasks/__tests__/support/task-fixtures.ts';

let harness: BenchTasksHarness;
let desk: PairedBench;
let spare: PairedBench;

beforeEach(async () => {
  harness = await BenchTasksHarness.start();
  desk = await harness.pair({ name: 'desk', tasks: true });
  spare = await harness.pair({ name: 'spare', tasks: true });
});

afterEach(async () => {
  await harness.stop();
});

const { COMMAND: command, MODEL: model, REPORT: report } = SessionOptionReports;

class Reported {
  static stored(taskId: string) {
    return SessionOptionReports.offered(harness.world.sessionOptions, {
      ...founding,
      taskId,
    });
  }

  static events() {
    return harness.published.filter(
      (event) => event.type === 'task.session-options-updated',
    );
  }
}

describe('PUT …/session-options', () => {
  it('stores the report and tells the workspace with ids only', async () => {
    const { task, claimId } = await harness.chat.claimed({ bench: desk });

    const answer = await harness.chat.reportSessionOptions({
      bench: desk,
      taskId: task.id,
      claimId,
      options: report,
    });

    expect(answer.statusCode).toBe(204);
    await expect(Reported.stored(task.id)).resolves.toMatchObject(report);
    expect(Reported.events()).toEqual([
      {
        type: 'task.session-options-updated',
        audience: harness.workspaceAudience,
        data: { taskId: task.id, threadId: task.threadId },
      },
    ]);
  });

  it('keeps the first of the commands that share a name, and reads absent lists as empty', async () => {
    const { task, claimId } = await harness.chat.claimed({ bench: desk });

    const answer = await harness.chat.reportSessionOptions({
      bench: desk,
      taskId: task.id,
      claimId,
      options: {
        models: [{ id: 'haiku', name: 'Haiku' }],
        commands: [
          { name: 'review', description: 'First', argumentHint: '' },
          { name: 'review', description: 'Second', argumentHint: '' },
        ],
        currentModel: null,
      },
    });

    expect(answer.statusCode).toBe(204);
    await expect(Reported.stored(task.id)).resolves.toMatchObject({
      models: [{ id: 'haiku', effortLevels: [] }],
      commands: [{ description: 'First', aliases: [] }],
      currentModel: null,
    });
  });
});

describe('PUT …/session-options, what it keeps', () => {
  it('takes a report as the runner prints it', async () => {
    const { task, claimId } = await harness.chat.claimed({ bench: desk });
    const printed = {
      models: [
        {
          id: 'default',
          name: '',
          resolvedModel: 'claude-opus-5-5',
          effortLevels: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
        { id: 'haiku', name: 'Haiku', effortLevels: [] },
      ],
      commands: [
        {
          name: 'greet',
          description: '',
          argumentHint: '<name>',
          aliases: ['hi', 'hi'],
        },
      ],
      currentModel: 'claude-opus-5-5',
    };

    const answer = await harness.chat.reportSessionOptions({
      bench: desk,
      taskId: task.id,
      claimId,
      options: printed,
    });

    expect(answer.statusCode).toBe(204);
    await expect(Reported.stored(task.id)).resolves.toEqual(printed);
  });
});

describe('PUT …/session-options, what it does not refuse', () => {
  it('drops a model a chat cannot ask for, and keeps the rest of the report', async () => {
    const { task, claimId } = await harness.chat.claimed({ bench: desk });

    const answer = await harness.chat.reportSessionOptions({
      bench: desk,
      taskId: task.id,
      claimId,
      options: {
        ...report,
        models: [
          { ...model, id: '***' },
          { ...model, id: '-flag' },
          { ...model, resolvedModel: 'claude [masked]' },
        ],
        currentModel: '<synthetic> model',
      },
    });

    expect(answer.statusCode).toBe(204);
    await expect(Reported.stored(task.id)).resolves.toMatchObject({
      models: [{ id: 'opus', resolvedModel: 'claude [masked]' }],
      commands: [command],
      currentModel: '<synthetic> model',
    });
  });

  it('keeps aliases that repeat or name another command', async () => {
    const { task, claimId } = await harness.chat.claimed({ bench: desk });
    const commands = [
      { ...command, name: 'greet', aliases: ['hi', 'hi', 'wave'] },
      { ...command, name: 'wave', aliases: [] },
    ];

    await harness.chat.reportSessionOptions({
      bench: desk,
      taskId: task.id,
      claimId,
      options: { ...report, commands },
    });

    await expect(Reported.stored(task.id)).resolves.toMatchObject({ commands });
  });
});

describe('PUT …/session-options, how it cleans a report', () => {
  it('drops a NUL character and replaces half of a surrogate pair', async () => {
    const { task, claimId } = await harness.chat.claimed({ bench: desk });

    await harness.chat.reportSessionOptions({
      bench: desk,
      taskId: task.id,
      claimId,
      options: SessionOptionReports.withCommand({
        description: 'a\u0000b\ud83d',
      }),
    });

    await expect(Reported.stored(task.id)).resolves.toMatchObject({
      commands: [{ description: 'ab\ufffd' }],
    });
  });

  it('drops an effort level that has no text left, and keeps the rest', async () => {
    const { task, claimId } = await harness.chat.claimed({ bench: desk });

    const answer = await harness.chat.reportSessionOptions({
      bench: desk,
      taskId: task.id,
      claimId,
      options: {
        ...report,
        models: [{ ...model, effortLevels: ['\u0000', 'high'] }],
      },
    });

    expect(answer.statusCode).toBe(204);
    await expect(Reported.stored(task.id)).resolves.toMatchObject({
      models: [{ effortLevels: ['high'] }],
    });
  });
});

describe('PUT …/session-options refusals', () => {
  it('refuses a bench without the claim, and a claim that is not the chat’s', async () => {
    const { task, claimId } = await harness.chat.claimed({ bench: desk });
    const call = { taskId: task.id, options: report };

    const other = await harness.chat.reportSessionOptions({
      ...call,
      bench: spare,
      claimId,
    });
    const lapsed = await harness.chat.reportSessionOptions({
      ...call,
      bench: desk,
      claimId: crypto.randomUUID(),
    });

    expect([other, lapsed]).toMatchObject([
      { statusCode: 409, body: { code: 'TASK_LEASE_LOST' } },
      { statusCode: 409, body: { code: 'TASK_LEASE_LOST' } },
    ]);
    await expect(Reported.stored(task.id)).resolves.toEqual(
      SessionOptionReports.NOTHING,
    );
    expect(Reported.events()).toEqual([]);
  });

  it('refuses a task that is not a chat', async () => {
    const { task, claimId } = await harness.claimed({ bench: desk });

    const answer = await harness.chat.reportSessionOptions({
      bench: desk,
      taskId: task.id,
      claimId,
      options: report,
    });

    expect(answer).toMatchObject({
      statusCode: 409,
      body: { code: 'TASK_NOT_CHAT' },
    });
    await expect(Reported.stored(task.id)).resolves.toEqual(
      SessionOptionReports.NOTHING,
    );
  });
});
