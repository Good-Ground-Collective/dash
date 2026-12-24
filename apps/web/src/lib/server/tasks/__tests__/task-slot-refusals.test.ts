import { describe, expect, it } from 'vitest';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { TaskSlotRefusals } from '#lib/server/tasks/task-slot-refusals.ts';

const sent = ['studio', 'attic'].map((benchId) => ({
  benchId,
  taskTimeLimitMinutes: 30,
  chatSilenceLimitMinutes: 60,
  chatIdleTimeoutMinutes: 15,
}));

const refusedSave = { path: 'api/tasks/settings', status: 400 };

describe('TaskSlotRefusals.of', () => {
  it('gives each refused bench its own reason, commas within a reason included', () => {
    const error = new MissionControlError({
      ...refusedSave,
      code: 'FST_ERR_VALIDATION',
      message:
        'body/benches/0/maxSlots Invalid input: expected int, received number, body/benches/1/maxSlots Too small: expected number to be >=1',
    });

    expect(TaskSlotRefusals.of({ error, sent })).toEqual({
      studio: 'Invalid input: expected int, received number',
      attic: 'Too small: expected number to be >=1',
    });
  });

  it.each([
    ['an error that is not from Mission Control', new Error('offline')],
    [
      'another Mission Control code',
      new MissionControlError({
        ...refusedSave,
        code: 'BENCH_NOT_FOUND',
        message: 'body/benches/0/maxSlots Too big',
      }),
    ],
    [
      'a validation error that names no slots',
      new MissionControlError({
        ...refusedSave,
        code: 'FST_ERR_VALIDATION',
        message: 'body/defaultBenchId Invalid UUID',
      }),
    ],
  ])('gives nothing for %s', (_name, error) => {
    expect(TaskSlotRefusals.of({ error, sent })).toEqual({});
  });

  it('gives only the slot reasons of a refusal that also names another field', () => {
    const error = new MissionControlError({
      ...refusedSave,
      code: 'FST_ERR_VALIDATION',
      message:
        'body/benches/0/taskTimeLimitMinutes Too small: expected number to be >=5, body/benches/1/maxSlots Too big: expected number to be <=32',
    });

    expect(TaskSlotRefusals.of({ error, sent })).toEqual({
      attic: 'Too big: expected number to be <=32',
    });
  });
});
