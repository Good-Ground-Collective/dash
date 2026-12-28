import { expect, it } from 'vitest';

import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import type { NewTaskImage } from '#src/tasks/images/contracts/task-image.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const sha256 = 'a'.repeat(64);
const otherSha256 = 'b'.repeat(64);

/** The images the owner sent their tasks, one row per task and digest. */
export class TaskImageCases {
  static define(world: () => TaskWorld): void {
    TaskImageCases.keepsOneRowPerTaskAndDigest(world);
    TaskImageCases.readsOnlyTheTasksOwnImages(world);
    TaskImageCases.namesObjectsNoTaskStillHolds(world);
    TaskImageCases.recordsAfterARemovalFinishes(world);
  }

  private static image(taskId: string, changes: Partial<NewTaskImage> = {}) {
    return {
      ownerUserId: taskIds.ada,
      taskId,
      sha256,
      mediaType: 'image/png',
      bytes: 12,
      objectKey: `tasks/${taskIds.ada}/${changes.sha256 ?? sha256}`,
      ...changes,
    } satisfies NewTaskImage;
  }

  private static keepsOneRowPerTaskAndDigest(world: () => TaskWorld): void {
    it('keeps an image sent twice for a task once, and answers the row it already holds', async () => {
      const chat = await TaskQueueing.queue(world(), { kind: 'chat' });

      const first = await world().images.record(TaskImageCases.image(chat.id), {
        workspaceId: foundingWorkspaceId,
      });
      const second = await world().images.record(
        TaskImageCases.image(chat.id),
        { workspaceId: foundingWorkspaceId },
      );

      expect(first.created).toBe(true);
      expect(second).toMatchObject({ created: false });
      expect(second.image.id).toBe(first.image.id);
    });
  }

  private static readsOnlyTheTasksOwnImages(world: () => TaskWorld): void {
    it('finds the images of one task by digest and none of another task’s', async () => {
      const chat = await TaskQueueing.queue(world(), { kind: 'chat' });
      const other = await TaskQueueing.queue(world(), { kind: 'chat' });
      await world().images.record(TaskImageCases.image(chat.id), {
        workspaceId: foundingWorkspaceId,
      });
      await world().images.record(
        TaskImageCases.image(chat.id, { sha256: otherSha256 }),
        { workspaceId: foundingWorkspaceId },
      );

      expect(
        await world().images.find({
          workspaceId: foundingWorkspaceId,
          taskId: chat.id,
          sha256,
        }),
      ).toMatchObject({ sha256, mediaType: 'image/png', bytes: 12 });
      expect(
        await world().images.find({
          workspaceId: foundingWorkspaceId,
          taskId: other.id,
          sha256,
        }),
      ).toBeNull();
      expect(
        (
          await world().images.findMany({
            workspaceId: foundingWorkspaceId,
            taskId: chat.id,
            sha256s: [sha256, otherSha256, 'c'.repeat(64)],
          })
        )
          .map((image) => image.sha256)
          .toSorted(),
      ).toEqual([sha256, otherSha256]);
      expect(
        await world().images.findMany({
          workspaceId: foundingWorkspaceId,
          taskId: other.id,
          sha256s: [sha256],
        }),
      ).toEqual([]);
    });
  }

  private static namesObjectsNoTaskStillHolds(world: () => TaskWorld): void {
    it('removes a task’s images and names only the objects no other task holds', async () => {
      const chat = await TaskQueueing.queue(world(), { kind: 'chat' });
      const other = await TaskQueueing.queue(world(), { kind: 'chat' });
      await world().images.record(TaskImageCases.image(chat.id), {
        workspaceId: foundingWorkspaceId,
      });
      await world().images.record(
        TaskImageCases.image(chat.id, { sha256: otherSha256 }),
        { workspaceId: foundingWorkspaceId },
      );
      await world().images.record(TaskImageCases.image(other.id), {
        workspaceId: foundingWorkspaceId,
      });

      const unreferenced = await world().images.removeForTask(chat.id);

      expect(unreferenced).toEqual([
        TaskImageCases.image(chat.id, { sha256: otherSha256 }).objectKey,
      ]);
      expect(
        await world().images.find({
          workspaceId: foundingWorkspaceId,
          taskId: chat.id,
          sha256,
        }),
      ).toBeNull();
      expect(
        await world().images.find({
          workspaceId: foundingWorkspaceId,
          taskId: other.id,
          sha256,
        }),
      ).not.toBeNull();
    });
  }

  private static recordsAfterARemovalFinishes(world: () => TaskWorld): void {
    it('lets a record of an object wait for the removal that is deleting it, then restores the object', async () => {
      const first = await TaskQueueing.queue(world(), { kind: 'chat' });
      const second = await TaskQueueing.queue(world(), { kind: 'chat' });
      await world().images.record(TaskImageCases.image(first.id), {
        workspaceId: foundingWorkspaceId,
      });
      const events: string[] = [];
      const removalStarted = Promise.withResolvers<void>();
      const releaseRemoval = Promise.withResolvers<void>();

      const removal = world().images.removeForTask(first.id, {
        remove: async () => {
          events.push('removal started');
          removalStarted.resolve();
          await releaseRemoval.promise;
          events.push('removal finished');
        },
      });
      await removalStarted.promise;
      const recording = world().images.record(TaskImageCases.image(second.id), {
        workspaceId: foundingWorkspaceId,
        ensureObject: async () => {
          events.push('object ensured');
        },
      });
      await new Promise((resolve) => {
        setTimeout(resolve, 100);
      });
      const eventsWhileRemoving = [...events];
      releaseRemoval.resolve();
      await Promise.all([removal, recording]);

      expect(eventsWhileRemoving).toEqual(['removal started']);
      expect(events).toEqual([
        'removal started',
        'removal finished',
        'object ensured',
      ]);
      expect(
        await world().images.find({
          workspaceId: foundingWorkspaceId,
          taskId: second.id,
          sha256,
        }),
      ).not.toBeNull();
    });
  }
}
