import { afterEach, describe, expect, it, vi } from 'vitest';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { TaskRefusals } from '#lib/server/tasks/task-refusals.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('TaskRefusals.of', () => {
  it('words a known refusal with its own sentence and status', () => {
    const refusal = TaskRefusals.of({
      error: new MissionControlError({
        path: '/api/tasks',
        status: 409,
        code: 'TASK_ALREADY_ENDED',
        message: 'ended',
      }),
      didNot: 'cancel the task',
    });

    expect(refusal.status).toBe(409);
    expect(refusal.message).toContain('already ended');
  });

  it('words an unknown refusal generally, with its own status', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    const refusal = TaskRefusals.of({
      error: new MissionControlError({
        path: '/api/tasks',
        status: 418,
        code: 'SOMETHING_NEW',
        message: 'odd',
      }),
      didNot: 'cancel the task',
    });

    expect(refusal).toEqual({
      status: 418,
      message: 'Mission Control didn’t cancel the task. Try again.',
    });
  });

  it('answers 502 when the failure did not come from Mission Control', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    const refusal = TaskRefusals.of({
      error: new Error('socket closed'),
      didNot: 'cancel the task',
    });

    expect(refusal.status).toBe(502);
  });
});

describe('TaskRefusals.of for work whose starter left', () => {
  it('says why it can’t run', () => {
    const refusal = TaskRefusals.of({
      error: new MissionControlError({
        path: '/api/tasks',
        status: 409,
        code: 'TASK_STARTER_LEFT',
      }),
      didNot: 'retry the task',
    });

    expect(refusal).toEqual({
      status: 409,
      message:
        'The person who started this is no longer in the workspace, so it can’t run.',
    });
  });
});

describe('TaskRefusals.of for a colleague’s Personal bench', () => {
  it('says the bench is Personal', () => {
    const refusal = TaskRefusals.of({
      error: new MissionControlError({
        path: '/api/tasks',
        status: 409,
        code: 'TASK_BENCH_PERSONAL',
      }),
      didNot: 'queue the task',
    });

    expect(refusal).toEqual({
      status: 409,
      message: 'That bench is Personal to the person who paired it.',
    });
  });
});
