import { describe, expect, it } from 'vitest';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { TaskSlotRefusals } from '#lib/server/tasks/task-slot-refusals.ts';

const sent = ['studio', 'attic'].map((benchId) => ({
  benchId,
  taskTimeLimitMinutes: 30,
  chatSilenceLimitMinutes: 60,
  chatIdleTimeoutMinutes: 15,
}));

describe('TaskSlotRefusals.of', () => {
  it('gives each refused bench its own reason, commas within a reason included', () => {
    const error = new MissionControlError({
      path: 'api/tasks/settings',
      status: 400,
      code: 'FST_ERR_VALIDATION',
      message:
        'body/benches/0/maxSlots Invalid input: expected int, received number, body/benches/1/maxSlots Too small: expected number to be >=1',
    });

    expect(TaskSlotRefusals.of({ error, sent })).toEqual({
      studio: 'Invalid input: expected int, received number',
      attic: 'Too small: expected number to be >=1',
    });
  });
});
