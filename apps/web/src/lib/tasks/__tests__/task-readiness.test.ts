import { describe, expect, it } from 'vitest';
import type { TaskBench } from '#lib/api/tasks/task-contracts.ts';
import { TaskReadiness } from '#lib/tasks/task-readiness.ts';

const bench: TaskBench = {
  benchId: '30000000-0000-4000-8000-000000000001',
  name: 'Studio Mac',
  online: true,
  allowed: true,
  ready: true,
  reason: null,
  chat: false,
};

describe('TaskReadiness.of', () => {
  it('reads an allowed, ready bench as Ready', () => {
    expect(TaskReadiness.of(bench)).toEqual({
      presence: 'Online',
      label: 'Ready',
      ready: true,
    });
  });

  it('asks to pair again when the bench lacks the task permission', () => {
    expect(
      TaskReadiness.of({ ...bench, allowed: false, ready: false }),
    ).toEqual({
      presence: 'Online',
      label: 'Pair again to allow tasks',
      ready: false,
    });
  });

  it('gives the bench’s own reason when it is allowed but not ready', () => {
    expect(
      TaskReadiness.of({
        ...bench,
        online: false,
        ready: false,
        reason: 'Node is missing',
      }),
    ).toEqual({
      presence: 'Offline',
      label: 'Cannot run tasks: Node is missing',
      ready: false,
    });
  });

  it('says so when the daemon gave no reason', () => {
    expect(TaskReadiness.of({ ...bench, ready: false }).label).toBe(
      'Cannot run tasks: the bench is not ready',
    );
  });
});
