import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { BenchTasksHarness } from '#src/tasks/__tests__/support/bench/bench-tasks-harness.ts';

let harness: BenchTasksHarness;

beforeEach(async () => {
  harness = await BenchTasksHarness.start();
});

afterEach(async () => {
  await harness.stop();
});

describe('a bench that sends a network with its messages', () => {
  it('changes nothing', async () => {
    const desk = await harness.pair({ name: 'desk', tasks: true });
    const { task, claimId } = await harness.claimed({ bench: desk });
    const held = { bench: desk, taskId: task.id, claimId };
    const sent = { network: 'local' };

    const update = await harness.update({
      ...held,
      payload: { summary: 'Working', ...sent },
    });
    const result = await harness.result({
      ...held,
      payload: { answer: 'Done.', ...sent },
    });

    expect([update.statusCode, result.statusCode]).toEqual([200, 204]);
    await expect(harness.stored(task.id)).resolves.toMatchObject({
      network: 'internet',
    });
  });
});
