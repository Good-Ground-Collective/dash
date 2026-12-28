import { expect, it } from 'vitest';

import type { TaskBenchLimits } from '#src/tasks/contracts/task.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import { TaskOwnershipError } from '#src/tasks/errors.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const defaults: TaskBenchLimits = {
  taskTimeLimitMinutes: 30,
  chatSilenceLimitMinutes: 60,
  chatIdleTimeoutMinutes: 15,
};

const chosen: TaskBenchLimits = {
  taskTimeLimitMinutes: 90,
  chatSilenceLimitMinutes: 120,
  chatIdleTimeoutMinutes: 5,
};

const workspace = { workspaceId: foundingWorkspaceId };

/** The limits set per bench: the defaults, replacing a choice, who saved it, which benches may be set, and what happens to it with the bench or person. */
export class BenchSettingsCases {
  static define(world: () => TaskWorld): void {
    BenchSettingsCases.defaultsToThirtySixtyFifteen(world);
    BenchSettingsCases.storesAndReplacesLimitsPerBench(world);
    BenchSettingsCases.recordsWhoSavedLast(world);
    BenchSettingsCases.refusesABenchOfAnotherWorkspace(world);
    BenchSettingsCases.dropsLimitsWithTheirBench(world);
    BenchSettingsCases.keepsLimitsWhenTheirAuthorIsDeleted(world);
  }

  private static async save(
    world: TaskWorld,
    benchId: string,
    settings: TaskBenchLimits = chosen,
    updatedBy: string = taskIds.ada,
  ): Promise<void> {
    await world.benchSettings.put({
      ...workspace,
      updatedBy,
      benchId,
      settings,
    });
  }

  private static defaultsToThirtySixtyFifteen(world: () => TaskWorld): void {
    it('gives a bench with no row thirty, sixty and fifteen minutes', async () => {
      expect(
        await world().benchSettings.get({
          workspaceId: foundingWorkspaceId,
          benchId: taskIds.deskBench,
        }),
      ).toEqual(defaults);
      expect((await world().benchSettings.list(workspace)).size).toBe(0);
    });
  }

  private static storesAndReplacesLimitsPerBench(world: () => TaskWorld): void {
    it("stores each bench's limits on its own and replaces them", async () => {
      await BenchSettingsCases.save(world(), taskIds.deskBench);
      const later = { ...chosen, taskTimeLimitMinutes: 45 };
      await BenchSettingsCases.save(world(), taskIds.deskBench, later);

      expect(
        await world().benchSettings.get({
          workspaceId: foundingWorkspaceId,
          benchId: taskIds.deskBench,
        }),
      ).toEqual(later);
      expect(
        await world().benchSettings.get({
          workspaceId: foundingWorkspaceId,
          benchId: taskIds.spareBench,
        }),
      ).toEqual(defaults);
      expect(await world().benchSettings.list(workspace)).toEqual(
        new Map([[taskIds.deskBench, { ...later, maxSlots: null }]]),
      );
    });
  }

  private static recordsWhoSavedLast(world: () => TaskWorld): void {
    it("takes any member's save of a colleague's bench and records who it was", async () => {
      await BenchSettingsCases.save(world(), taskIds.deskBench);
      expect(await world().benchSettingsSavedBy(taskIds.deskBench)).toBe(
        taskIds.ada,
      );

      await BenchSettingsCases.save(
        world(),
        taskIds.deskBench,
        chosen,
        taskIds.grace,
      );

      expect(await world().benchSettingsSavedBy(taskIds.deskBench)).toBe(
        taskIds.grace,
      );
    });
  }

  private static refusesABenchOfAnotherWorkspace(world: () => TaskWorld): void {
    it('refuses and does not list a bench of another workspace', async () => {
      await BenchSettingsCases.save(world(), taskIds.deskBench);
      await world().moveBench({
        benchId: taskIds.deskBench,
        workspaceId: taskIds.otherWorkspace,
      });

      await expect(
        BenchSettingsCases.save(world(), taskIds.deskBench, {
          ...chosen,
          taskTimeLimitMinutes: 45,
        }),
      ).rejects.toThrow(TaskOwnershipError);

      expect(
        await world().benchSettings.get({
          workspaceId: taskIds.otherWorkspace,
          benchId: taskIds.deskBench,
        }),
      ).toEqual(chosen);
      expect((await world().benchSettings.list(workspace)).size).toBe(0);
      expect(
        (
          await world().benchSettings.list({
            workspaceId: taskIds.otherWorkspace,
          })
        ).size,
      ).toBe(1);
    });
  }

  private static dropsLimitsWithTheirBench(world: () => TaskWorld): void {
    it('drops the limits of a removed bench and keeps the other bench', async () => {
      await BenchSettingsCases.save(world(), taskIds.deskBench);
      await BenchSettingsCases.save(world(), taskIds.spareBench);

      await world().removeBench(taskIds.deskBench);

      expect([...(await world().benchSettings.list(workspace)).keys()]).toEqual(
        [taskIds.spareBench],
      );
    });
  }

  private static keepsLimitsWhenTheirAuthorIsDeleted(
    world: () => TaskWorld,
  ): void {
    it("keeps a bench's limits when whoever saved them is deleted, naming no one", async () => {
      await BenchSettingsCases.save(
        world(),
        taskIds.deskBench,
        chosen,
        taskIds.grace,
      );

      await world().removeUser(taskIds.grace);

      expect(
        await world().benchSettings.get({
          workspaceId: foundingWorkspaceId,
          benchId: taskIds.deskBench,
        }),
      ).toEqual(chosen);
      expect(await world().benchSettingsSavedBy(taskIds.deskBench)).toBeNull();
    });
  }
}
