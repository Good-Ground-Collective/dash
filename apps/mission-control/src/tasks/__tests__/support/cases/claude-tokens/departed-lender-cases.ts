import { expect, it } from 'vitest';

import {
  taskIds,
  TaskFixtures,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const { ada, grace, deskBench } = taskIds;

/** What is read about an agent's tokens once a lender has left its workspace, short of claiming. */
export class DepartedLenderCases {
  static define(world: () => TaskWorld): void {
    DepartedLenderCases.findsNoLoanOfTheirs(world);
    DepartedLenderCases.holdsBackTheirQueuedTask(world);
  }

  /** An agent Ada and Grace both lent a token to, before Ada left. */
  private static async adaLeft(world: TaskWorld) {
    const { claudeTokens } = world;
    const agentId = await claudeTokens.addAgent();
    const adas = await claudeTokens.lend({ agentId, pinned: true });
    await claudeTokens.lend({ agentId, ownerUserId: grace });

    await world.leaveWorkspace(ada);

    return { agentId, adas };
  }

  private static findsNoLoanOfTheirs(world: () => TaskWorld): void {
    it('neither finds, describes nor counts the loan of a starter who left, keeping a colleague’s', async () => {
      const { agentId, adas } = await DepartedLenderCases.adaLeft(world());
      const { selection } = world().claudeTokens;
      const now = TaskFixtures.after(5);
      const asked = {
        workspaceId: foundingWorkspaceId,
        agentProfileId: agentId,
        starterUserId: ada,
        now,
      };
      const counted = (starterUserId: string) =>
        selection.agentsWithUsableToken({
          workspaceId: foundingWorkspaceId,
          agentProfileIds: [agentId],
          starterUserId,
          now,
        });

      await expect(
        selection.isLent({ ...asked, claudeTokenId: adas }),
      ).resolves.toBe(false);
      await expect(selection.standingFor(asked)).resolves.toBeNull();
      await expect(counted(ada)).resolves.toEqual(new Set());
      await expect(counted(grace)).resolves.toEqual(new Set([agentId]));
    });
  }

  private static holdsBackTheirQueuedTask(world: () => TaskWorld): void {
    it('has the queued task of a starter who left wait for a token', async () => {
      const { agentId } = await DepartedLenderCases.adaLeft(world());
      const task = await TaskQueueing.queue(world(), {
        ownerUserId: ada,
        benchId: deskBench,
        agentId,
      });

      await expect(world().claudeTokens.waits.among([task])).resolves.toEqual(
        new Set([task.id]),
      );
    });
  }
}
