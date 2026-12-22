import { describe, expect, it } from 'vitest';

import { MessageContract } from '#src/messages/__tests__/support/message-contract.js';
import { SharedFixtures } from '#src/messages/__tests__/support/shared-fixtures.js';
import {
  taskAssigned,
  taskResult,
  taskUpdate,
} from '#src/messages/task/task-messages.js';
import {
  knownTaskFailureCodes,
  knownTaskKinds,
  knownTaskRateLimitTypes,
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

const envelope = {
  schemaVersion: '1.0',
  id: '6f1c2a4e-8b3d-4c5e-9f70-1a2b3c4d5e6f',
  emittedAt: '2026-12-20T09:30:00Z',
};
const assigned = {
  taskId: 'task-1',
  claimId: 'claim-1',
  threadId: 'thread-1',
  ownerId: 'owner-1',
  kind: 'research',
  question: 'Why is the build slow?',
  earlier: [],
  links: {},
  leaseExpiresAt: '2026-12-20T09:32:00Z',
  limits: { maxRunSeconds: 1800, permissionWaitSeconds: 900 },
  queuedAt: '2026-12-20T09:29:00Z',
};
const update = { taskId: 'task-1', claimId: 'claim-1', state: 'running' };
const result = {
  taskId: 'task-1',
  claimId: 'claim-1',
  outcome: 'done',
  startedAt: '2026-12-20T09:30:00Z',
  endedAt: '2026-12-20T09:40:00Z',
};

type Json = string | number | boolean | Json[] | { [key: string]: Json };
type Payload = Record<string, Json>;

class TaskMessages {
  static assigned(payload: Payload) {
    return {
      ...envelope,
      kind: 'task.assigned',
      payload: { ...assigned, ...payload },
    };
  }

  static update(payload: Payload) {
    return {
      ...envelope,
      kind: 'task.update',
      payload: { ...update, ...payload },
    };
  }

  static result(payload: Payload) {
    return {
      ...envelope,
      kind: 'task.result',
      payload: { ...result, ...payload },
    };
  }

  static earlierTurns(count: number) {
    return Array.from({ length: count }, () => TaskMessages.turn('a'));
  }

  static permissionWait(permissionWaitSeconds: number) {
    return { limits: { maxRunSeconds: 1800, permissionWaitSeconds } };
  }

  static rateLimit(reading: Payload) {
    return TaskMessages.update({
      rateLimit: {
        status: 'allowed',
        observedAt: '2026-12-20T09:30:00Z',
        ...reading,
      },
    });
  }

  static turn(answer: string) {
    return { taskId: 'task-0', question: 'Before?', answer };
  }
}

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

  it.each([0, 1])(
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

  it('fails to parse an empty state', () => {
    const message = TaskMessages.update({ state: '' });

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
