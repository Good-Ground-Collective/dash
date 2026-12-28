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

describe('the network of a task', () => {
  it.each([
    { sent: {}, read: 'internet' },
    { sent: { network: 'local' }, read: 'local' },
    { sent: { network: 'internet' }, read: 'internet' },
    { sent: { network: 'lan' }, read: 'internet' },
    { sent: { network: null }, read: 'internet' },
  ])('reads a task sent with $sent as $read', ({ sent, read }) => {
    const { network: _, ...task } = SampleTasks.task();

    expect(taskSchema.parse({ ...task, ...sent }).network).toBe(read);
  });
});
