import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  BenchTasksHarness,
  type PairedBench,
} from '#src/tasks/__tests__/support/bench/bench-tasks-harness.ts';
import { SessionOptionReports } from '#src/tasks/__tests__/support/chat/session-option-reports.ts';
import { founding } from '#src/tasks/__tests__/support/task-fixtures.ts';
import {
  sessionAliasesMax,
  sessionArgumentHintMax,
  sessionCommandsMax,
  sessionDescriptionMax,
  sessionEffortLevelsMax,
  sessionModelsMax,
  sessionNameMax,
  sessionOptionsBodyLimitBytes,
} from '#src/tasks/definitions/session-options/session-option-limits.ts';

let harness: BenchTasksHarness;
let desk: PairedBench;

beforeEach(async () => {
  harness = await BenchTasksHarness.start();
  desk = await harness.pair({ name: 'desk', tasks: true });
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
}

const long = 'a'.repeat(sessionDescriptionMax + 1);

type ReportedOptions = Parameters<
  BenchTasksHarness['chat']['reportSessionOptions']
>[0]['options'];

const overLimit: [string, () => ReportedOptions][] = [
  [
    'too many models',
    () => ({ ...report, models: Array(sessionModelsMax + 1).fill(model) }),
  ],
  [
    'too many commands',
    () => ({
      ...report,
      commands: Array(sessionCommandsMax + 1).fill(command),
    }),
  ],
  [
    'too many effort levels',
    () =>
      SessionOptionReports.withModel({
        effortLevels: Array(sessionEffortLevelsMax + 1).fill('low'),
      }),
  ],
  [
    'too many aliases',
    () =>
      SessionOptionReports.withCommand({
        aliases: Array(sessionAliasesMax + 1).fill('r'),
      }),
  ],
  [
    'a long model id',
    () => SessionOptionReports.withModel({ id: long.slice(0, 257) }),
  ],
  [
    'a long resolved model',
    () => SessionOptionReports.withModel({ resolvedModel: long.slice(0, 257) }),
  ],
  [
    'an empty resolved model',
    () => SessionOptionReports.withModel({ resolvedModel: '' }),
  ],
  ['an empty current model', () => ({ ...report, currentModel: '' })],
  [
    'a long model name',
    () =>
      SessionOptionReports.withModel({
        name: long.slice(0, sessionNameMax + 1),
      }),
  ],
  [
    'a long effort level',
    () => SessionOptionReports.withModel({ effortLevels: [long.slice(0, 65)] }),
  ],
  [
    'a long command name',
    () =>
      SessionOptionReports.withCommand({
        name: long.slice(0, sessionNameMax + 1),
      }),
  ],
  [
    'a long description',
    () => SessionOptionReports.withCommand({ description: long }),
  ],
  [
    'a long argument hint',
    () =>
      SessionOptionReports.withCommand({
        argumentHint: long.slice(0, sessionArgumentHintMax + 1),
      }),
  ],
  [
    'a long alias',
    () =>
      SessionOptionReports.withCommand({
        aliases: [long.slice(0, sessionNameMax + 1)],
      }),
  ],
  [
    'a long current model',
    () => ({ ...report, currentModel: long.slice(0, 257) }),
  ],
];

describe('PUT …/session-options limits', () => {
  it.each(overLimit)('refuses %s', async (_, options) => {
    const { task, claimId } = await harness.chat.claimed({ bench: desk });

    const answer = await harness.chat.reportSessionOptions({
      bench: desk,
      taskId: task.id,
      claimId,
      options: options(),
    });

    expect(answer.statusCode).toBe(400);
    await expect(Reported.stored(task.id)).resolves.toEqual(
      SessionOptionReports.NOTHING,
    );
  });

  it('refuses a body over 512 KiB whose lists are each within their limits', async () => {
    const { task, claimId } = await harness.chat.claimed({ bench: desk });
    const description = 'a'.repeat(sessionDescriptionMax);
    const commands = Array.from(
      {
        length:
          Math.ceil(sessionOptionsBodyLimitBytes / sessionDescriptionMax) + 1,
      },
      (_, index) => ({ ...command, name: `c${index}`, description }),
    );

    const answer = await harness.chat.reportSessionOptions({
      bench: desk,
      taskId: task.id,
      claimId,
      options: { ...report, commands },
    });

    expect(answer.statusCode).toBe(413);
    await expect(Reported.stored(task.id)).resolves.toEqual(
      SessionOptionReports.NOTHING,
    );
  });
});
