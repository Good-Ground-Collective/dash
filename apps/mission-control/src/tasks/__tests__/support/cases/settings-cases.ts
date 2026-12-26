import { expect, it } from 'vitest';

import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import { TaskOwnershipError } from '#src/tasks/errors.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const ada = { ownerUserId: taskIds.ada, workspaceId: foundingWorkspaceId };
const grace = { ownerUserId: taskIds.grace, workspaceId: foundingWorkspaceId };
const adaElsewhere = {
  ownerUserId: taskIds.ada,
  workspaceId: taskIds.otherWorkspace,
};

/** A person's task settings: their default bench in each workspace, which benches it may be, and what happens to it with the bench or person. */
export class SettingsCases {
  static define(world: () => TaskWorld): void {
    SettingsCases.storesDefaultBench(world);
    SettingsCases.keepsOneDefaultInEachWorkspace(world);
    SettingsCases.takesAColleaguesBench(world);
    SettingsCases.refusesABenchOfAnotherWorkspace(world);
    SettingsCases.keepsSettingsWhenBenchIsRemoved(world);
    SettingsCases.deletesSettingsWithTheirPerson(world);
  }

  private static storesDefaultBench(world: () => TaskWorld): void {
    it("stores the person's default bench, replaces it, and clears it", async () => {
      expect(await world().settings.get(ada)).toBeNull();

      await world().settings.put({
        ...ada,
        defaultBenchId: taskIds.deskBench,
      });
      await world().settings.put({
        ...ada,
        defaultBenchId: taskIds.spareBench,
      });
      expect((await world().settings.get(ada))?.defaultBenchId).toBe(
        taskIds.spareBench,
      );

      await world().settings.put({ ...ada, defaultBenchId: null });
      expect((await world().settings.get(ada))?.defaultBenchId).toBeNull();
    });
  }

  private static keepsOneDefaultInEachWorkspace(world: () => TaskWorld): void {
    it("keeps a default of its own in each workspace, and clearing one leaves the other's", async () => {
      await world().moveBench({
        benchId: taskIds.spareBench,
        workspaceId: taskIds.otherWorkspace,
      });
      await world().settings.put({
        ...ada,
        defaultBenchId: taskIds.deskBench,
      });
      await world().settings.put({
        ...adaElsewhere,
        defaultBenchId: taskIds.spareBench,
      });

      expect((await world().settings.get(ada))?.defaultBenchId).toBe(
        taskIds.deskBench,
      );

      await world().settings.put({ ...ada, defaultBenchId: null });

      expect((await world().settings.get(adaElsewhere))?.defaultBenchId).toBe(
        taskIds.spareBench,
      );
    });
  }

  private static takesAColleaguesBench(world: () => TaskWorld): void {
    it('takes a bench a colleague paired in the workspace', async () => {
      await world().settings.put({
        ...ada,
        defaultBenchId: taskIds.graceBench,
      });

      expect((await world().settings.get(ada))?.defaultBenchId).toBe(
        taskIds.graceBench,
      );
    });
  }

  private static refusesABenchOfAnotherWorkspace(world: () => TaskWorld): void {
    it('refuses a default bench of another workspace, and stores nothing', async () => {
      await world().moveBench({
        benchId: taskIds.graceBench,
        workspaceId: taskIds.otherWorkspace,
      });

      await expect(
        world().settings.put({ ...ada, defaultBenchId: taskIds.graceBench }),
      ).rejects.toThrow(TaskOwnershipError);

      expect(await world().settings.get(ada)).toBeNull();
    });
  }

  private static keepsSettingsWhenBenchIsRemoved(world: () => TaskWorld): void {
    it("keeps the person's settings when the default bench is removed, with no bench", async () => {
      await world().settings.put({
        ...ada,
        defaultBenchId: taskIds.deskBench,
      });

      await world().removeBench(taskIds.deskBench);

      expect(await world().settings.get(ada)).toMatchObject({
        ...ada,
        defaultBenchId: null,
      });
    });
  }

  private static deletesSettingsWithTheirPerson(world: () => TaskWorld): void {
    it("deletes a person's settings with them, and no one else's", async () => {
      await world().settings.put({
        ...ada,
        defaultBenchId: taskIds.deskBench,
      });
      await world().settings.put({
        ...grace,
        defaultBenchId: taskIds.graceBench,
      });

      await world().removeUser(taskIds.ada);

      expect(await world().settings.get(ada)).toBeNull();
      expect(await world().settings.get(grace)).not.toBeNull();
    });
  }
}
