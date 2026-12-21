import { describe, expect, it } from 'vitest';
import type { TaskBench } from '#lib/api/tasks/task-contracts.ts';
import { TaskBenchOptions } from '#lib/tasks/task-bench-options.ts';

const mac: TaskBench = {
  benchId: '30000000-0000-4000-8000-000000000001',
  name: 'Studio Mac',
  online: true,
  allowed: true,
  ready: true,
  reason: null,
};
const unpaired: TaskBench = {
  benchId: '30000000-0000-4000-8000-000000000002',
  name: 'Old Linux',
  online: false,
  allowed: false,
  ready: false,
  reason: null,
};
const broken: TaskBench = {
  benchId: '30000000-0000-4000-8000-000000000003',
  name: 'Desk',
  online: true,
  allowed: true,
  ready: false,
  reason: 'Node is missing',
};

describe('TaskBenchOptions.of', () => {
  it('refuses a bench that is not allowed or not ready, saying why', () => {
    const options = TaskBenchOptions.of({
      benches: [mac, unpaired, broken],
      defaultBenchId: null,
    });

    expect(options.map(({ label, refusal }) => [label, refusal])).toEqual([
      ['Studio Mac', null],
      ['Old Linux: Pair again to allow tasks', 'Pair again to allow tasks'],
      [
        'Desk: Cannot run tasks: Node is missing',
        'Cannot run tasks: Node is missing',
      ],
    ]);
  });
});

describe('TaskBenchOptions.preset', () => {
  const choices = (defaultBenchId: string | null) => ({
    benches: [mac, unpaired, broken],
    defaultBenchId,
  });

  it('starts on the default bench', () => {
    expect(TaskBenchOptions.preset({ choices: choices(mac.benchId) })).toBe(
      mac.benchId,
    );
  });

  it('starts on the preferred bench before the default', () => {
    expect(
      TaskBenchOptions.preset({
        choices: {
          benches: [mac, { ...mac, benchId: 'other' }],
          defaultBenchId: mac.benchId,
        },
        preferred: 'other',
      }),
    ).toBe('other');
  });

  it('starts on nothing when the default bench cannot run tasks, or none is set', () => {
    expect(TaskBenchOptions.preset({ choices: choices(broken.benchId) })).toBe(
      '',
    );
    expect(TaskBenchOptions.preset({ choices: choices(null) })).toBe('');
    expect(TaskBenchOptions.preset({ choices: null })).toBe('');
  });
});
