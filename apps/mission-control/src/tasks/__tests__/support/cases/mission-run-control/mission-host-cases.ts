import { describe, expect, it } from 'vitest';

import { MissionRunFixtures } from '#src/tasks/__tests__/support/cases/mission-run-control/mission-run-fixtures.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import type { TaskClaimProps } from '#src/tasks/contracts/task-operations.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const benchId = taskIds.deskBench;

/** A mission on the host queued to the desk bench, and what a bench on `os` gets of it. */
class HostMissions {
  static queued(world: TaskWorld): Promise<Task> {
    return TaskQueueing.queue(world, {
      kind: 'chat',
      queuedAt: MissionRunFixtures.at(0),
      mission: {
        objectiveId: 'I_epic',
        scopeKind: 'epic',
        scopeId: '12',
        settings: {
          trustedLogins: ['octocat'],
          baseBranch: 'main',
          ticketsInFlight: 1,
          sandbox: 'host',
        },
      },
    });
  }

  static async offered(world: TaskWorld, os?: string | null) {
    const offers = await world.tasks.offers(
      { workspaceId: foundingWorkspaceId, benchId },
      10,
      os === undefined ? {} : { os },
    );
    return offers.map(({ id }) => id);
  }

  static claim(world: TaskWorld, task: Task, os?: string | null) {
    const props: TaskClaimProps = {
      workspaceId: foundingWorkspaceId,
      benchId,
      taskId: task.id,
      now: MissionRunFixtures.at(300),
    };
    if (os !== undefined) {
      props.os = os;
    }
    return world.tasks.claim(props);
  }
}

/** A mission on the host reaches a Mac and no other bench, however often it is queued again. */
export class MissionHostCases {
  static run(world: () => TaskWorld): void {
    describe('a mission on the host', () => {
      it.each([undefined, null, 'linux', 'Darwin', 'windows'])(
        'is neither offered to nor claimed by a bench on %s',
        async (os) => {
          const task = await HostMissions.queued(world());

          await expect(HostMissions.offered(world(), os)).resolves.toEqual([]);
          await expect(HostMissions.claim(world(), task, os)).resolves.toEqual({
            kind: 'unavailable',
          });
        },
      );

      it('is offered to and claimed by a Mac', async () => {
        const task = await HostMissions.queued(world());

        await expect(HostMissions.offered(world(), 'darwin')).resolves.toEqual([
          task.id,
        ]);
        await expect(
          HostMissions.claim(world(), task, 'darwin'),
        ).resolves.toMatchObject({ kind: 'claimed' });
      });

      it('stays on the host and for a Mac once released and queued again', async () => {
        const task = await HostMissions.queued(world());
        await HostMissions.claim(world(), task, 'darwin');
        await world().chatTasks.releaseLapsed({
          taskId: task.id,
          leaseExpiredBefore: MissionRunFixtures.at(900),
          now: MissionRunFixtures.at(900),
        });

        const requeued = await world().chatTasks.resume({
          workspaceId: task.workspaceId,
          taskId: task.id,
        });

        expect(requeued).toMatchObject({
          state: 'queued',
          mission: { settings: { sandbox: 'host' } },
        });
        await expect(HostMissions.offered(world(), 'linux')).resolves.toEqual(
          [],
        );
        await expect(
          HostMissions.claim(world(), task, 'linux'),
        ).resolves.toEqual({ kind: 'unavailable' });
        await expect(
          HostMissions.claim(world(), task, 'darwin'),
        ).resolves.toMatchObject({
          kind: 'claimed',
          task: { mission: { settings: { sandbox: 'host' } } },
        });
      });
    });
  }
}
