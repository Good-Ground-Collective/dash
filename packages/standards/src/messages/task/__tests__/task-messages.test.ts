import { describe, expect, it } from 'vitest';

import { MessageContract } from '#src/messages/__tests__/support/message-contract.js';
import { SharedFixtures } from '#src/messages/__tests__/support/shared-fixtures.js';
import { TaskMessages } from '#src/messages/task/__tests__/support/task-messages.js';
import {
  taskAssigned,
  taskResult,
  taskUpdate,
} from '#src/messages/task/task-messages.js';
import {
  knownTaskFailureCodes,
  knownTaskKinds,
  knownTaskNetworkModes,
  knownTaskRateLimitStatuses,
  knownTaskRateLimitTypes,
  knownTaskSandboxModes,
  knownTaskStates,
  taskAnswerMax,
  taskEarlierMax,
  taskFailureMessageMax,
  taskOpenStringMax,
  taskPermissionWaitMaxSeconds,
  taskQuestionMax,
  taskSummaryMax,
} from '#src/messages/task/task-vocabulary.js';

await MessageContract.describe(taskAssigned);
await MessageContract.describe(taskUpdate);
await MessageContract.describe(taskResult);
const validateAssigned = await SharedFixtures.compileJsonSchema(taskAssigned);
const validateUpdate = await SharedFixtures.compileJsonSchema(taskUpdate);
const validateResult = await SharedFixtures.compileJsonSchema(taskResult);

describe('task.assigned', () => {
  it.each([
    ['a 4,000 character question', { question: 'q'.repeat(taskQuestionMax) }],
    [
      'ten earlier turns',
      { earlier: TaskMessages.earlierTurns(taskEarlierMax) },
    ],
    [
      'a 64 KiB earlier answer',
      { earlier: [TaskMessages.turn('a'.repeat(taskAnswerMax))] },
    ],
    [
      'a 960 second permission wait',
      TaskMessages.permissionWait(taskPermissionWaitMaxSeconds),
    ],
    ['a kind it does not know', { kind: 'review' }],
    ['an owner/repo repository', { repository: 'acme/app' }],
  ])('parses %s, in Zod and in the JSON Schema', (_name, payload) => {
    const message = TaskMessages.assigned(payload);

    expect(taskAssigned.schema.safeParse(message).success).toBe(true);
    expect(validateAssigned(message)).toBe(true);
  });
});

describe('task.assigned limits', () => {
  it.each([
    ['an empty question', { question: '' }],
    [
      'a 4,001 character question',
      { question: 'q'.repeat(taskQuestionMax + 1) },
    ],
    [
      'eleven earlier turns',
      {
        earlier: TaskMessages.earlierTurns(taskEarlierMax + 1),
      },
    ],
    [
      'an earlier answer over 64 KiB',
      { earlier: [TaskMessages.turn('a'.repeat(taskAnswerMax + 1))] },
    ],
    [
      'a 961 second permission wait',
      TaskMessages.permissionWait(taskPermissionWaitMaxSeconds + 1),
    ],
    ['an empty kind', { kind: '' }],
    ['a repository without an owner', { repository: 'app' }],
    ['a repository with a space', { repository: 'acme/my app' }],
  ])('fails to parse %s, in Zod and in the JSON Schema', (_name, payload) => {
    const message = TaskMessages.assigned(payload);

    expect(taskAssigned.schema.safeParse(message).success).toBe(false);
    expect(validateAssigned(message)).toBe(false);
  });

  it('drops links.repository, so there is one repository field', () => {
    const message = TaskMessages.assigned({
      links: { ticket: '#12', repository: 'other/repo' },
    });
    const parsed = taskAssigned.schema.parse(message);

    expect(parsed.payload.links).toEqual({ ticket: '#12' });
  });

  it.each([...knownTaskKinds, 'review'])(
    'parses the kind %s, known or not',
    (kind) => {
      const message = TaskMessages.assigned({ kind });

      expect(taskAssigned.schema.safeParse(message).success).toBe(true);
      expect(validateAssigned(message)).toBe(true);
    },
  );

  it('parses a 256 character resumeSessionId and fails a 257 character one', () => {
    const fits = TaskMessages.assigned({ resumeSessionId: 'r'.repeat(256) });
    const over = TaskMessages.assigned({ resumeSessionId: 'r'.repeat(257) });

    expect(taskAssigned.schema.safeParse(fits).success).toBe(true);
    expect(validateAssigned(fits)).toBe(true);
    expect(taskAssigned.schema.safeParse(over).success).toBe(false);
    expect(validateAssigned(over)).toBe(false);
  });
});

describe('task.update', () => {
  it.each([...knownTaskStates, 'paused'])(
    'parses the state %s, known or not',
    (state) => {
      const message = TaskMessages.update({ state });

      expect(taskUpdate.schema.safeParse(message).success).toBe(true);
      expect(validateUpdate(message)).toBe(true);
    },
  );

  it('parses a 500 character summary and fails a 501 character one', () => {
    const fits = TaskMessages.update({ summary: 's'.repeat(taskSummaryMax) });
    const over = TaskMessages.update({
      summary: 's'.repeat(taskSummaryMax + 1),
    });

    expect(taskUpdate.schema.safeParse(fits).success).toBe(true);
    expect(validateUpdate(fits)).toBe(true);
    expect(taskUpdate.schema.safeParse(over).success).toBe(false);
    expect(validateUpdate(over)).toBe(false);
  });

  it('fails to parse a negative seq, in Zod and in the JSON Schema', () => {
    const message = TaskMessages.update({ seq: -1 });

    expect(taskUpdate.schema.safeParse(message).success).toBe(false);
    expect(validateUpdate(message)).toBe(false);
  });

  it('fails to parse an empty state', () => {
    const message = TaskMessages.update({ state: '' });

    expect(taskUpdate.schema.safeParse(message).success).toBe(false);
    expect(validateUpdate(message)).toBe(false);
  });
});

describe('task.update rate limit', () => {
  it.each([...knownTaskRateLimitStatuses, 'throttled'])(
    'parses the rate-limit status %s, known or not',
    (status) => {
      const message = TaskMessages.rateLimit({ status });

      expect(taskUpdate.schema.safeParse(message).success).toBe(true);
      expect(validateUpdate(message)).toBe(true);
    },
  );

  it.each([
    ['an empty', ''],
    ['a 65 character', 's'.repeat(taskOpenStringMax + 1)],
  ])('fails to parse %s rate-limit status', (_name, status) => {
    const message = TaskMessages.rateLimit({ status });

    expect(taskUpdate.schema.safeParse(message).success).toBe(false);
    expect(validateUpdate(message)).toBe(false);
  });

  it.each([0, 1, 1.5])(
    'parses a rate-limit utilization of exactly %s',
    (utilization) => {
      const message = TaskMessages.rateLimit({ utilization });

      expect(taskUpdate.schema.safeParse(message).success).toBe(true);
      expect(validateUpdate(message)).toBe(true);
    },
  );

  it.each([...knownTaskRateLimitTypes, 'thirty_day'])(
    'parses the rate-limit type %s, known or not',
    (rateLimitType) => {
      const message = TaskMessages.rateLimit({ rateLimitType });

      expect(taskUpdate.schema.safeParse(message).success).toBe(true);
      expect(validateUpdate(message)).toBe(true);
    },
  );

  it.each([
    ['an empty', ''],
    ['a 65 character', 't'.repeat(taskOpenStringMax + 1)],
  ])('fails to parse %s rate-limit type', (_name, rateLimitType) => {
    const message = TaskMessages.rateLimit({ rateLimitType });

    expect(taskUpdate.schema.safeParse(message).success).toBe(false);
    expect(validateUpdate(message)).toBe(false);
  });
});

describe('task.result', () => {
  it.each([...knownTaskFailureCodes, 'disk_full'])(
    'parses the failure code %s, known or not',
    (code) => {
      const message = TaskMessages.result({
        outcome: 'failed',
        failure: { code, message: 'It broke.' },
      });

      expect(taskResult.schema.safeParse(message).success).toBe(true);
      expect(validateResult(message)).toBe(true);
    },
  );

  it.each([
    [
      'a failure message over 2,000 characters',
      {
        outcome: 'failed',
        failure: {
          code: 'runner_error',
          message: 'm'.repeat(taskFailureMessageMax + 1),
        },
      },
    ],
    ['an answer over 64 KiB', { answer: 'a'.repeat(taskAnswerMax + 1) }],
    ['an unknown outcome', { outcome: 'paused' }],
    ['a fractional numTurns', { numTurns: 2.5 }],
  ])('fails to parse %s, in Zod and in the JSON Schema', (_name, payload) => {
    const message = TaskMessages.result(payload);

    expect(taskResult.schema.safeParse(message).success).toBe(false);
    expect(validateResult(message)).toBe(false);
  });

  it('parses an integer numTurns', () => {
    const message = TaskMessages.result({ numTurns: 3 });

    expect(taskResult.schema.safeParse(message).success).toBe(true);
    expect(validateResult(message)).toBe(true);
  });

  it('parses a 64 KiB answer and a 2,000 character failure message', () => {
    const message = TaskMessages.result({
      outcome: 'failed',
      answer: 'a'.repeat(taskAnswerMax),
      failure: {
        code: 'runner_error',
        message: 'm'.repeat(taskFailureMessageMax),
      },
    });

    expect(taskResult.schema.safeParse(message).success).toBe(true);
    expect(validateResult(message)).toBe(true);
  });
});

describe('task.result failure rule', () => {
  it.each([
    ['failed without a failure', { outcome: 'failed' }],
    [
      'done with a failure',
      {
        outcome: 'done',
        failure: { code: 'runner_error', message: 'It broke.' },
      },
    ],
  ])(
    "parses %s, since the failure rule is the sender's, in Zod and in the JSON Schema",
    (_name, payload) => {
      const message = TaskMessages.result(payload);

      expect(taskResult.schema.safeParse(message).success).toBe(true);
      expect(validateResult(message)).toBe(true);
    },
  );
});

describe('task.assigned sandbox', () => {
  it('parses a 1.4 message without the field, and leaves it absent', () => {
    const message = { ...TaskMessages.assigned({}), schemaVersion: '1.4' };

    expect(validateAssigned(message)).toBe(true);
    expect(taskAssigned.schema.parse(message).payload).not.toHaveProperty(
      'sandbox',
    );
  });

  it('knows the container and host modes, and reads a newer one as it is', () => {
    expect(knownTaskSandboxModes).toEqual(['container', 'host']);
    expect(
      taskAssigned.schema.parse(TaskMessages.assigned({ sandbox: 'vm' }))
        .payload.sandbox,
    ).toBe('vm');
  });
});

describe('task.assigned network', () => {
  it('parses a 1.5 message without the field, and leaves it absent', () => {
    const message = { ...TaskMessages.assigned({}), schemaVersion: '1.5' };

    expect(validateAssigned(message)).toBe(true);
    expect(taskAssigned.schema.parse(message).payload).not.toHaveProperty(
      'network',
    );
  });

  it('knows the internet and local modes, and reads a newer one as it is', () => {
    expect(knownTaskNetworkModes).toEqual(['internet', 'local']);
    expect(
      taskAssigned.schema.parse(TaskMessages.assigned({ network: 'lan' }))
        .payload.network,
    ).toBe('lan');
  });
});
