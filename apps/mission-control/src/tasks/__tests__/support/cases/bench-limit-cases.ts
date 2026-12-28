import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { expect, it } from 'vitest';

import {
  TaskFixtures,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';

/** The queries that find tasks past what their own bench's owner allows. */
export class BenchLimitCases {
  static define(world: () => TaskWorld): void {
    BenchLimitCases.findsTasksOverTheirBenchLimit(world);
    BenchLimitCases.bindsEveryMembersTasks(world);
    BenchLimitCases.findsSilentChats(world);
    BenchLimitCases.sparesChatsThatMovedSinceListed(world);
  }

  private static findsTasksOverTheirBenchLimit(world: () => TaskWorld): void {
    it("holds each research task to its own bench's time limit, and a chat to none of them", async () => {
      await world().benchSettings.put({
        updatedBy: taskIds.ada,
        workspaceId: foundingWorkspaceId,
        benchId: taskIds.spareBench,
        settings: {
          taskTimeLimitMinutes: 60,
          chatSilenceLimitMinutes: 60,
          chatIdleTimeoutMinutes: 15,
        },
      });
      const desk = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(0),
      });
      const spare = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(0),
        benchId: taskIds.spareBench,
      });
      await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(0),
        kind: 'chat',
      });

      const afterDeskLimit = TaskFixtures.after(30 * 60 + 121);
      const afterSpareLimit = TaskFixtures.after(60 * 60 + 121);

      expect(
        (await world().tasks.overTime(afterDeskLimit)).map((task) => task.id),
      ).toEqual([desk.id]);
      expect(
        (await world().tasks.overTime(afterSpareLimit))
          .map((task) => task.id)
          .sort(),
      ).toEqual([desk.id, spare.id].sort());
    });
  }

  private static bindsEveryMembersTasks(world: () => TaskWorld): void {
    it("holds every member's task on a bench to the limits any member saved for it", async () => {
      await world().benchSettings.put({
        updatedBy: taskIds.grace,
        workspaceId: foundingWorkspaceId,
        benchId: taskIds.deskBench,
        settings: {
          taskTimeLimitMinutes: 60,
          chatSilenceLimitMinutes: 60,
          chatIdleTimeoutMinutes: 15,
          maxSlots: 3,
        },
      });
      const own = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(0),
      });
      const colleagues = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(0),
        ownerUserId: taskIds.grace,
      });

      expect(
        await world().tasks.overTime(TaskFixtures.after(30 * 60 + 121)),
      ).toEqual([]);
      expect(
        (await world().tasks.overTime(TaskFixtures.after(60 * 60 + 121)))
          .map((task) => task.id)
          .sort(),
      ).toEqual([own.id, colleagues.id].sort());
      expect(
        await world().benchSlots.usage({
          workspaceId: foundingWorkspaceId,
          benchId: taskIds.deskBench,
        }),
      ).toEqual({
        capacity: 3,
        used: 2,
      });
    });
  }

  private static findsSilentChats(world: () => TaskWorld): void {
    it("returns a running chat only once its bench has been silent past the bench's limit, and never one waiting on the owner", async () => {
      await BenchLimitCases.silenceSpareAfterTenMinutes(world());
      const desk = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(0),
        kind: 'chat',
      });
      const spare = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(0),
        benchId: taskIds.spareBench,
        kind: 'chat',
      });
      await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(0),
        benchId: taskIds.graceBench,
        ownerUserId: taskIds.grace,
      });

      expect(await world().tasks.silent(TaskFixtures.after(600))).toEqual([]);
      expect(
        (await world().tasks.silent(TaskFixtures.after(601))).map(
          (task) => task.id,
        ),
      ).toEqual([spare.id]);

      await world().tasks.applyUpdate({
        workspaceId: foundingWorkspaceId,
        taskId: spare.id,
        claimId: TaskQueueing.claimIdOf(spare),
        state: 'running',
        seq: 1,
        now: TaskFixtures.after(500),
      });
      await world().tasks.renew({
        workspaceId: foundingWorkspaceId,
        taskId: desk.id,
        claimId: TaskQueueing.claimIdOf(desk),
        now: TaskFixtures.after(3500),
      });
      expect(await world().tasks.silent(TaskFixtures.after(1100))).toEqual([]);
      expect(
        (await world().tasks.silent(TaskFixtures.after(3601))).map(
          (task) => task.id,
        ),
      ).toEqual([desk.id, spare.id]);

      await world().tasks.applyUpdate({
        workspaceId: foundingWorkspaceId,
        taskId: desk.id,
        claimId: TaskQueueing.claimIdOf(desk),
        state: 'waiting_on_you',
        questionId: 'question-1',
        seq: 1,
        now: TaskFixtures.after(3600),
      });
      expect(
        (await world().tasks.silent(TaskFixtures.after(20_000))).map(
          (task) => task.id,
        ),
      ).toEqual([spare.id]);
    });
  }

  private static async silenceSpareAfterTenMinutes(
    world: TaskWorld,
  ): Promise<void> {
    await world.benchSettings.put({
      updatedBy: taskIds.ada,
      workspaceId: foundingWorkspaceId,
      benchId: taskIds.spareBench,
      settings: {
        taskTimeLimitMinutes: 30,
        chatSilenceLimitMinutes: 10,
        chatIdleTimeoutMinutes: 15,
      },
    });
  }

  private static sparesChatsThatMovedSinceListed(world: () => TaskWorld): void {
    it('does not fail a listed chat that reported progress or began waiting on the owner after it was listed', async () => {
      const progressed = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(0),
        kind: 'chat',
      });
      const waiting = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(0),
        kind: 'chat',
      });
      const listed = await world().tasks.silent(TaskFixtures.after(3601));
      expect(listed.map((task) => task.id).sort()).toEqual(
        [progressed.id, waiting.id].sort(),
      );

      await world().tasks.applyUpdate({
        workspaceId: foundingWorkspaceId,
        taskId: progressed.id,
        claimId: TaskQueueing.claimIdOf(progressed),
        state: 'running',
        seq: 1,
        now: TaskFixtures.after(3600),
      });
      await world().tasks.applyUpdate({
        workspaceId: foundingWorkspaceId,
        taskId: waiting.id,
        claimId: TaskQueueing.claimIdOf(waiting),
        state: 'waiting_on_you',
        questionId: 'question-1',
        seq: 1,
        now: TaskFixtures.after(3600),
      });

      for (const task of listed) {
        expect(
          await world().tasks.failBySweep({
            taskId: task.id,
            reason: 'silence_limit',
            state: 'failed',
            onlyIfState: 'running',
            lastProgressAt: task.lastProgressAt,
            now: TaskFixtures.after(3601),
          }),
        ).toBeNull();
      }
      expect(
        (await world().tasks.silent(TaskFixtures.after(3601))).map(
          (task) => task.state,
        ),
      ).toEqual([]);
    });
  }
}
