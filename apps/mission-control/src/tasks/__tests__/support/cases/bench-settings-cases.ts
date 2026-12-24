import { expect, it } from 'vitest';

import type { TaskBenchLimits } from '#src/tasks/contracts/task.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import { TaskOwnershipError } from '#src/tasks/errors.ts';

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

/** The limits an owner sets per bench: the defaults, replacing a choice, whose bench it may be, and what happens to it with the bench or owner. */
export class BenchSettingsCases {
  static define(world: () => TaskWorld): void {
    BenchSettingsCases.defaultsToThirtySixtyFifteen(world);
    BenchSettingsCases.storesAndReplacesLimitsPerBench(world);
    BenchSettingsCases.refusesAnotherPersonsBench(world);
    BenchSettingsCases.dropsLimitsWithTheirBench(world);
    BenchSettingsCases.dropsLimitsWithTheirOwner(world);
  }

  private static defaultsToThirtySixtyFifteen(world: () => TaskWorld): void {
    it('gives a bench with no row thirty, sixty and fifteen minutes', async () => {
      expect(
        await world().benchSettings.get(taskIds.ada, taskIds.deskBench),
      ).toEqual(defaults);
      expect((await world().benchSettings.list(taskIds.ada)).size).toBe(0);
    });
  }

  private static storesAndReplacesLimitsPerBench(world: () => TaskWorld): void {
    it("stores each bench's limits on its own and replaces them", async () => {
      await world().benchSettings.put(taskIds.ada, taskIds.deskBench, chosen);
      const later = { ...chosen, taskTimeLimitMinutes: 45 };
      await world().benchSettings.put(taskIds.ada, taskIds.deskBench, later);

      expect(
        await world().benchSettings.get(taskIds.ada, taskIds.deskBench),
      ).toEqual(later);
      expect(
        await world().benchSettings.get(taskIds.ada, taskIds.spareBench),
      ).toEqual(defaults);
      expect(await world().benchSettings.list(taskIds.ada)).toEqual(
        new Map([[taskIds.deskBench, { ...later, maxSlots: null }]]),
      );
    });
  }

  private static refusesAnotherPersonsBench(world: () => TaskWorld): void {
    it("refuses a bench that is not the person's, and stores nothing", async () => {
      await expect(
        world().benchSettings.put(taskIds.ada, taskIds.graceBench, chosen),
      ).rejects.toThrow(TaskOwnershipError);

      expect(
        await world().benchSettings.get(taskIds.grace, taskIds.graceBench),
      ).toEqual(defaults);
      expect((await world().benchSettings.list(taskIds.ada)).size).toBe(0);
    });
  }

  private static dropsLimitsWithTheirBench(world: () => TaskWorld): void {
    it('drops the limits of a removed bench and keeps the other bench', async () => {
      await world().benchSettings.put(taskIds.ada, taskIds.deskBench, chosen);
      await world().benchSettings.put(taskIds.ada, taskIds.spareBench, chosen);

      await world().removeBench(taskIds.deskBench);

      expect([
        ...(await world().benchSettings.list(taskIds.ada)).keys(),
      ]).toEqual([taskIds.spareBench]);
    });
  }

  private static dropsLimitsWithTheirOwner(world: () => TaskWorld): void {
    it("drops a person's limits with them, and no one else's", async () => {
      await world().benchSettings.put(taskIds.ada, taskIds.deskBench, chosen);
      await world().benchSettings.put(
        taskIds.grace,
        taskIds.graceBench,
        chosen,
      );

      await world().removeUser(taskIds.ada);

      expect((await world().benchSettings.list(taskIds.ada)).size).toBe(0);
      expect((await world().benchSettings.list(taskIds.grace)).size).toBe(1);
    });
  }
}
