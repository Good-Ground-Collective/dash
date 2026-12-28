import { expect, it } from 'vitest';

import {
  TaskFixtures,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** The Claude token a claim gives a task its owner pinned one on. */
export class PinnedTokenClaimCases {
  static define(world: () => TaskWorld): void {
    PinnedTokenClaimCases.prefersThePin(world);
    PinnedTokenClaimCases.fallsBack(world);
  }

  private static prefersThePin(world: () => TaskWorld): void {
    it("gives the task's pinned token over the agent's own choice", async () => {
      const { agentId, own, chosen } = await PinnedTokenClaimCases.lent(world);

      const claimed = await PinnedTokenClaimCases.claimPinned(world(), {
        agentId,
        claudeTokenPinId: chosen,
      });

      expect(claimed).toMatchObject({ task: { claudeTokenId: chosen } });
      expect(chosen).not.toBe(own);
    });
  }

  private static fallsBack(world: () => TaskWorld): void {
    it('falls back to the agent’s choice when the pinned token is broken', async () => {
      const { agentId, own, chosen } = await PinnedTokenClaimCases.lent(world);
      await world().claudeTokens.tokens.markBroken({
        id: chosen,
        reason: 'Refused',
        at: TaskFixtures.after(1),
        claimedAt: TaskFixtures.after(1),
      });

      const claimed = await PinnedTokenClaimCases.claimPinned(world(), {
        agentId,
        claudeTokenPinId: chosen,
      });

      expect(claimed).toMatchObject({ task: { claudeTokenId: own } });
    });

    it('falls back to the agent’s choice while the pinned token is rejected', async () => {
      const { agentId, own, chosen } = await PinnedTokenClaimCases.lent(world);
      await world().claudeTokens.tokens.recordReading({
        id: chosen,
        reading: {
          rateLimitStatus: 'rejected',
          fiveHourResetsAt: TaskFixtures.after(60),
          observedAt: TaskFixtures.after(1),
        },
      });

      const claimed = await PinnedTokenClaimCases.claimPinned(world(), {
        agentId,
        claudeTokenPinId: chosen,
      });

      expect(claimed).toMatchObject({ task: { claudeTokenId: own } });
    });

    it('falls back when the pinned token is a colleague’s', async () => {
      const { agentId, own } = await PinnedTokenClaimCases.lent(world);
      const colleagues = await world().claudeTokens.lend({
        agentId,
        ownerUserId: taskIds.grace,
      });

      const claimed = await PinnedTokenClaimCases.claimPinned(world(), {
        agentId,
        claudeTokenPinId: colleagues,
      });

      expect(claimed).toMatchObject({ task: { claudeTokenId: own } });
    });

    it('falls back when the pinned token is no longer lent to the agent', async () => {
      const { agentId, own } = await PinnedTokenClaimCases.lent(world);
      const elsewhere = await world().claudeTokens.lend({
        agentId: await world().claudeTokens.addAgent(),
      });

      const claimed = await PinnedTokenClaimCases.claimPinned(world(), {
        agentId,
        claudeTokenPinId: elsewhere,
      });

      expect(claimed).toMatchObject({ task: { claudeTokenId: own } });
    });
  }

  /** An agent with a token it pins itself and a second one. */
  private static async lent(world: () => TaskWorld) {
    const { claudeTokens } = world();
    const agentId = await claudeTokens.addAgent();
    const own = await claudeTokens.lend({ agentId, pinned: true });
    const chosen = await claudeTokens.lend({ agentId });
    return { agentId, own, chosen };
  }

  private static async claimPinned(
    world: TaskWorld,
    task: { agentId: string; claudeTokenPinId: string },
  ) {
    const queued = await TaskQueueing.queue(world, task);
    return world.tasks.claim({
      workspaceId: foundingWorkspaceId,
      benchId: taskIds.deskBench,
      taskId: queued.id,
      now: TaskFixtures.after(5),
    });
  }
}
