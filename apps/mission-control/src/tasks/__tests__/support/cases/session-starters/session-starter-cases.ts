import { describe, expect, it } from 'vitest';

import {
  TaskFixtures,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import type { NewTask } from '#src/tasks/contracts/task.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const session = {
  principalId: taskIds.deskBench,
  sessionId: 'session-shared',
  workspaceId: foundingWorkspaceId,
};

/** Who is named as the starter of a bench's session. */
export class SessionStarterCases {
  static define(world: () => TaskWorld): void {
    describe('the starter of a session', () => {
      it('is whoever started the task the bench runs it for', async () => {
        await SessionStarterCases.ran(world(), { ownerUserId: taskIds.grace });

        await expect(world().starters.starterOf(session)).resolves.toBe(
          taskIds.grace,
        );
      });

      it('stays the owner of the work when a colleague authored a later task of the session', async () => {
        const owned = { ownerUserId: taskIds.grace };
        await SessionStarterCases.ran(world(), owned);
        await SessionStarterCases.ran(world(), {
          ...owned,
          origin: 'retry',
          authorUserId: taskIds.ada,
        });

        await expect(world().starters.starterOf(session)).resolves.toBe(
          taskIds.grace,
        );
      });

      it('is nobody when tasks of the session were started by different people', async () => {
        await SessionStarterCases.ran(world(), { ownerUserId: taskIds.grace });
        await SessionStarterCases.ran(world(), { ownerUserId: taskIds.ada });

        await expect(world().starters.starterOf(session)).resolves.toBeNull();
      });

      it.each([
        { name: 'session', sessionId: 'session-other' },
        { name: 'bench', principalId: taskIds.spareBench },
        { name: 'workspace', workspaceId: taskIds.ada },
      ])('is nobody for another $name', async ({ name: _name, ...other }) => {
        await SessionStarterCases.ran(world(), { ownerUserId: taskIds.grace });

        await expect(
          world().starters.starterOf({ ...session, ...other }),
        ).resolves.toBeNull();
      });
    });
  }

  /** A task the desk bench ran to its end in the shared session. */
  private static async ran(
    world: TaskWorld,
    changes: Partial<NewTask>,
  ): Promise<void> {
    const queued = await TaskQueueing.queue(world, {
      benchId: session.principalId,
      ...changes,
    });
    const claimed = await world.tasks.claim({
      workspaceId: foundingWorkspaceId,
      benchId: session.principalId,
      taskId: queued.id,
      now: TaskFixtures.after(1),
    });
    if (claimed.kind !== 'claimed') {
      throw new TypeError(`The claim came to ${claimed.kind}`);
    }
    await world.tasks.finish({
      workspaceId: foundingWorkspaceId,
      benchId: session.principalId,
      taskId: queued.id,
      claimId: TaskQueueing.claimIdOf(claimed.task),
      outcome: 'done',
      sessionId: session.sessionId,
      now: TaskFixtures.after(2),
    });
  }
}
