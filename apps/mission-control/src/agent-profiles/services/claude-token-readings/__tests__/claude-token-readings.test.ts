import { beforeEach, describe, expect, it } from 'vitest';

import { InMemoryTaskClaudeTokens } from '#src/tasks/__tests__/support/claude-tokens/in-memory-task-claude-tokens.ts';
import { TaskClaudeTokens } from '#src/tasks/__tests__/support/claude-tokens/task-claude-tokens.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';

const reading = {
  status: 'allowed_warning',
  rateLimitType: 'five_hour',
  utilization: 0.75,
  resetsAt: '2026-03-01T15:00:00Z',
  observedAt: '2026-03-01T12:00:00Z',
} as const;

describe('StoredClaudeTokenReadings', () => {
  let claudeTokens: TaskClaudeTokens;
  let claudeTokenId: string;

  beforeEach(async () => {
    claudeTokens = new TaskClaudeTokens({
      store: new InMemoryTaskClaudeTokens(),
    });
    claudeTokenId = await claudeTokens.lend({ agentId: 'agent' });
  });

  const stored = () => claudeTokens.tokens.find({ id: claudeTokenId });

  it('keeps a five-hour reading and tells the owner', async () => {
    await claudeTokens.readings.record({ claudeTokenId, reading });

    await expect(stored()).resolves.toMatchObject({
      rateLimitStatus: 'allowed_warning',
      fiveHourUtilization: 0.75,
      fiveHourResetsAt: new Date(reading.resetsAt),
      observedAt: new Date(reading.observedAt),
    });
    expect(claudeTokens.announced).toEqual([
      { userId: taskIds.ada, claudeTokenId },
    ]);
  });

  it('keeps a use above the whole limit as the whole limit', async () => {
    await claudeTokens.readings.record({
      claudeTokenId,
      reading: { ...reading, utilization: 1.4 },
    });

    await expect(stored()).resolves.toMatchObject({ fiveHourUtilization: 1 });
  });

  it('ignores a reading no newer than the one held', async () => {
    await claudeTokens.readings.record({ claudeTokenId, reading });
    await claudeTokens.readings.record({
      claudeTokenId,
      reading: {
        ...reading,
        utilization: 0.1,
        observedAt: '2026-03-01T11:00:00Z',
      },
    });

    await expect(stored()).resolves.toMatchObject({
      fiveHourUtilization: 0.75,
    });
    expect(claudeTokens.announced).toHaveLength(1);
  });

  it.each([
    ['of another window', { ...reading, rateLimitType: 'seven_day' }],
    ['of an unnamed window', { ...reading, rateLimitType: undefined }],
    ['with an unknown status', { ...reading, status: 'throttled' }],
  ])('drops a reading %s', async (_name, dropped) => {
    await claudeTokens.readings.record({ claudeTokenId, reading: dropped });

    await expect(stored()).resolves.toMatchObject({ observedAt: null });
    expect(claudeTokens.announced).toEqual([]);
  });
});
