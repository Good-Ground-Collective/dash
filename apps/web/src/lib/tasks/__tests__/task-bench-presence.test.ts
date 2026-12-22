import { describe, expect, it } from 'vitest';
import type { TaskBench } from '#lib/api/tasks/task-contracts.ts';
import { TaskBenchPresence } from '#lib/tasks/task-bench-presence.ts';

const mac: TaskBench = {
  benchId: '30000000-0000-4000-8000-000000000001',
  name: 'Studio Mac',
  online: true,
  allowed: true,
  ready: true,
  reason: null,
  chat: false,
};
const unpaired: TaskBench = {
  benchId: '30000000-0000-4000-8000-000000000002',
  name: 'Old Linux',
  online: false,
  allowed: false,
  ready: false,
  reason: null,
  chat: false,
};

describe('TaskBenchPresence.isOnline', () => {
  const choices = { benches: [mac, unpaired], defaultBenchId: null };

  it('reads the bench’s own presence', () => {
    expect(
      TaskBenchPresence.isOnline({ choices, benchId: unpaired.benchId }),
    ).toBe(false);
    expect(TaskBenchPresence.isOnline({ choices, benchId: mac.benchId })).toBe(
      true,
    );
  });

  it('claims nothing about a bench it knows nothing about', () => {
    expect(TaskBenchPresence.isOnline({ choices: null, benchId: 'x' })).toBe(
      true,
    );
    expect(TaskBenchPresence.isOnline({ choices, benchId: null })).toBe(true);
  });
});
