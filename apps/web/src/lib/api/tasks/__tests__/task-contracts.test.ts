import { describe, expect, it } from 'vitest';
import { taskSchema } from '#lib/api/tasks/task-contracts.ts';
import { SampleTasks } from '#lib/tasks/__tests__/support/sample-tasks.ts';

describe('taskSchema', () => {
  it.each([
    { sent: {}, read: undefined },
    { sent: { waitingFor: null }, read: null },
    { sent: { waitingFor: 'claude_token' }, read: 'claude_token' },
    { sent: { waitingFor: 'a_newer_wait' }, read: null },
  ])('reads the wait of a task sent with $sent', ({ sent, read }) => {
    const { waitingFor: _, ...task } = SampleTasks.task();

    const parsed = taskSchema.parse({ ...task, ...sent });

    expect(parsed.waitingFor).toBe(read);
  });
});
