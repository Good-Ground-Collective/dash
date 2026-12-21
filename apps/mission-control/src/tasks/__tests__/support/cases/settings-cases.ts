import { expect, it } from 'vitest';

import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import { TaskOwnershipError } from '#src/tasks/errors.ts';

/** The owner's task settings: the default bench, whose bench it may be, and what happens to it with the bench or owner. */
export class SettingsCases {
  static define(world: () => TaskWorld): void {
    SettingsCases.storesDefaultBench(world);
    SettingsCases.refusesAnotherPersonsBench(world);
    SettingsCases.keepsSettingsWhenBenchIsRemoved(world);
    SettingsCases.deletesSettingsWithTheirOwner(world);
  }

  private static storesDefaultBench(world: () => TaskWorld): void {
    it("stores the owner's default bench, replaces it, and clears it", async () => {
      expect(await world().settings.get(taskIds.ada)).toBeNull();

      await world().settings.put(taskIds.ada, taskIds.deskBench);
      await world().settings.put(taskIds.ada, taskIds.spareBench);
      expect((await world().settings.get(taskIds.ada))?.defaultBenchId).toBe(
        taskIds.spareBench,
      );

      await world().settings.put(taskIds.ada, null);
      expect(
        (await world().settings.get(taskIds.ada))?.defaultBenchId,
      ).toBeNull();
    });
  }

  private static refusesAnotherPersonsBench(world: () => TaskWorld): void {
    it("refuses a default bench that is not the person's, and stores nothing", async () => {
      await expect(
        world().settings.put(taskIds.ada, taskIds.graceBench),
      ).rejects.toThrow(TaskOwnershipError);

      expect(await world().settings.get(taskIds.ada)).toBeNull();
    });
  }

  private static keepsSettingsWhenBenchIsRemoved(world: () => TaskWorld): void {
    it("keeps the owner's settings when the default bench is removed, with no bench", async () => {
      await world().settings.put(taskIds.ada, taskIds.deskBench);

      await world().removeBench(taskIds.deskBench);

      expect(await world().settings.get(taskIds.ada)).toMatchObject({
        ownerUserId: taskIds.ada,
        defaultBenchId: null,
      });
    });
  }

  private static deletesSettingsWithTheirOwner(world: () => TaskWorld): void {
    it("deletes a person's settings with them, and no one else's", async () => {
      await world().settings.put(taskIds.ada, taskIds.deskBench);
      await world().settings.put(taskIds.grace, taskIds.graceBench);

      await world().removeUser(taskIds.ada);

      expect(await world().settings.get(taskIds.ada)).toBeNull();
      expect(await world().settings.get(taskIds.grace)).not.toBeNull();
    });
  }
}
