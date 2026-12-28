import { expect, it } from 'vitest';

import {
  taskIds,
  TaskFixtures,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const { ada, grace, deskBench, graceBench } = taskIds;

/** Whose loan a claim draws on when more than one member lent the agent a token. */
export class LenderClaimCases {
  static define(world: () => TaskWorld): void {
    LenderClaimCases.drawsOnTheStartersOwn(world);
    LenderClaimCases.ignoresALenderWhoLeft(world);
  }

  private static async claimFor(
    world: TaskWorld,
    props: { ownerUserId: string; benchId: string; agentId: string },
  ) {
    const task = await TaskQueueing.queue(world, props);
    return world.tasks.claim({
      workspaceId: foundingWorkspaceId,
      benchId: props.benchId,
      taskId: task.id,
      now: TaskFixtures.after(5),
    });
  }

  private static drawsOnTheStartersOwn(world: () => TaskWorld): void {
    it.each([
      ['pinned', true],
      ['unpinned', false],
    ])(
      'gives each starter their own token when both are %s',
      async (_name, pinned) => {
        const { claudeTokens } = world();
        const agentId = await claudeTokens.addAgent();
        const adas = await claudeTokens.lend({ agentId, pinned });
        const graces = await claudeTokens.lend({
          agentId,
          pinned,
          ownerUserId: grace,
        });

        await expect(
          LenderClaimCases.claimFor(world(), {
            ownerUserId: grace,
            benchId: graceBench,
            agentId,
          }),
        ).resolves.toMatchObject({ task: { claudeTokenId: graces } });
        await expect(
          LenderClaimCases.claimFor(world(), {
            ownerUserId: ada,
            benchId: deskBench,
            agentId,
          }),
        ).resolves.toMatchObject({ task: { claudeTokenId: adas } });
      },
    );
  }

  private static ignoresALenderWhoLeft(world: () => TaskWorld): void {
    it('leaves the task queued when its starter lent and then left, noting no use', async () => {
      const { claudeTokens } = world();
      const agentId = await claudeTokens.addAgent();
      const id = await claudeTokens.lend({ agentId, pinned: true });

      await world().leaveWorkspace(ada);
      const result = await LenderClaimCases.claimFor(world(), {
        ownerUserId: ada,
        benchId: deskBench,
        agentId,
      });

      expect(result).toEqual({ kind: 'no_claude_token' });
      await expect(claudeTokens.tokens.find({ id })).resolves.toMatchObject({
        lastUsedAt: null,
      });
    });
  }
}
