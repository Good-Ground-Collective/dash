import { randomUUID } from 'node:crypto';

import { expect, it } from 'vitest';

import {
  taskIds,
  TaskFixtures,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';

/** Whether a task with no agent is said to wait for a Claude token, by the state of its starter's only one. */
export class WaitingTokenCases {
  static define(world: () => TaskWorld): void {
    it('does not wait while the starter’s only token is rejected, which a claim still takes', async () => {
      const { claudeTokens } = world();
      const id = await claudeTokens.hold();
      await claudeTokens.tokens.recordReading({
        id,
        reading: {
          rateLimitStatus: 'rejected',
          fiveHourResetsAt: TaskFixtures.after(60),
          observedAt: TaskFixtures.after(1),
        },
      });
      const task = await TaskQueueing.queue(world());

      await expect(claudeTokens.waits.among([task])).resolves.toEqual(
        new Set(),
      );
    });

    it('waits while the starter’s only token is broken', async () => {
      const { claudeTokens } = world();
      const id = await claudeTokens.hold();
      await claudeTokens.tokens.markBroken({
        id,
        reason: 'Refused',
        at: TaskFixtures.after(1),
        claimedAt: TaskFixtures.after(1),
      });
      const task = await TaskQueueing.queue(world());

      await expect(claudeTokens.waits.among([task])).resolves.toEqual(
        new Set([task.id]),
      );
    });

    it('waits while the starter’s only token no longer opens', async () => {
      const { claudeTokens } = world();
      await claudeTokens.tokens.create({
        id: randomUUID(),
        ownerUserId: taskIds.ada,
        label: 'Sealed under an old secret',
        sealedToken: 'no-longer-opens',
        lastFour: 'EEEE',
      });
      const task = await TaskQueueing.queue(world());

      await expect(claudeTokens.waits.among([task])).resolves.toEqual(
        new Set([task.id]),
      );
    });
  }
}
