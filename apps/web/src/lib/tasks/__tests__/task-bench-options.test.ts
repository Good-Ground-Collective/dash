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
  chat: true,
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
const broken: TaskBench = {
  benchId: '30000000-0000-4000-8000-000000000003',
  name: 'Desk',
  online: true,
  allowed: true,
  ready: false,
  reason: 'Node is missing',
  chat: false,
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

describe('TaskBenchOptions.supportsChat', () => {
  const choices = (defaultBenchId: string | null) => ({
    benches: [mac, unpaired, broken, { ...mac, benchId: 'old', chat: false }],
    defaultBenchId,
  });

  it('is true for a bench that can run tasks and says it runs chats', () => {
    expect(
      TaskBenchOptions.supportsChat({
        choices: choices(null),
        picked: mac.benchId,
      }),
    ).toBe(true);
  });

  it('is false for a bench that does not report chat, or cannot run tasks at all', () => {
    expect(
      TaskBenchOptions.supportsChat({ choices: choices(null), picked: 'old' }),
    ).toBe(false);
    expect(
      TaskBenchOptions.supportsChat({
        choices: { benches: [{ ...broken, chat: true }], defaultBenchId: null },
        picked: broken.benchId,
      }),
    ).toBe(false);
  });

  it('asks the default bench when none is picked, and is false without benches', () => {
    expect(
      TaskBenchOptions.supportsChat({
        choices: choices(mac.benchId),
        picked: '',
      }),
    ).toBe(true);
    expect(
      TaskBenchOptions.supportsChat({ choices: choices(null), picked: '' }),
    ).toBe(false);
    expect(TaskBenchOptions.supportsChat({ choices: null, picked: '' })).toBe(
      false,
    );
  });
});

describe('TaskBenchOptions.of with a Personal bench', () => {
  it('labels a colleague’s Personal bench as Personal', () => {
    const [option] = TaskBenchOptions.of({
      benches: [{ ...unpaired, refusalCode: 'TASK_BENCH_PERSONAL' }],
      defaultBenchId: null,
    });

    expect(option?.label).toBe(
      'Old Linux: Personal to the person who paired it',
    );
  });
});
