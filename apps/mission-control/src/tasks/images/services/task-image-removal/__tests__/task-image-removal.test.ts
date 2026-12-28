import { beforeEach, describe, expect, it, vi } from 'vitest';

import { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskImageObjectKeys } from '#src/tasks/images/contracts/task-image-object-keys.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let services: TaskServicesWorld;
beforeEach(async () => {
  services = new TaskServicesWorld();
  await services.allowPersonalWork();
});

describe('StoredTaskImageRemoval', () => {
  it('deletes the task’s image rows and their stored objects', async () => {
    const chat = await services.chatAsked();
    const id = await services.uploaded(chat.id, 1);

    await services.images.removal.removeFor({ taskId: chat.id });

    expect(
      await services.world.images.find({
        workspaceId: foundingWorkspaceId,
        taskId: chat.id,
        sha256: id,
      }),
    ).toBeNull();
    expect(services.images.store?.objects.size).toBe(0);
  });

  it('keeps the object another of the owner’s chats still holds', async () => {
    const first = await services.chatAsked();
    const second = await services.chatAsked({ question: 'And here?' });
    const id = await services.uploaded(first.id, 1);
    await services.uploaded(second.id, 1);

    await services.images.removal.removeFor({ taskId: first.id });

    expect(
      await services.world.images.find({
        workspaceId: foundingWorkspaceId,
        taskId: first.id,
        sha256: id,
      }),
    ).toBeNull();
    expect(
      await services.world.images.find({
        workspaceId: foundingWorkspaceId,
        taskId: second.id,
        sha256: id,
      }),
    ).not.toBeNull();
    expect([...(services.images.store?.objects.keys() ?? [])]).toEqual([
      TaskImageObjectKeys.of({ ownerUserId: taskIds.ada, sha256: id }),
    ]);
  });
});

describe('StoredTaskImageRemoval beside an upload', () => {
  it('keeps the object an upload for another chat stores while the removal is deleting', async () => {
    const first = await services.chatAsked();
    const second = await services.chatAsked({ question: 'And here?' });
    const id = await services.uploaded(first.id, 1);
    const store = services.images.store;
    if (store === null) {
      throw new TypeError('The services have no object store.');
    }
    const deleteObject = store.delete.bind(store);
    let deleting = (): void => undefined;
    const deleteStarted = new Promise<void>((resolve) => {
      deleting = resolve;
    });
    let proceed = (): void => undefined;
    const mayDelete = new Promise<void>((resolve) => {
      proceed = resolve;
    });
    vi.spyOn(store, 'delete').mockImplementation(async (key) => {
      deleting();
      await mayDelete;
      await deleteObject(key);
    });

    const removing = services.images.removal.removeFor({ taskId: first.id });
    await deleteStarted;
    const uploading = services.uploaded(second.id, 1);
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
    proceed();
    await Promise.all([removing, uploading]);

    expect(
      await services.world.images.find({
        workspaceId: foundingWorkspaceId,
        taskId: second.id,
        sha256: id,
      }),
    ).not.toBeNull();
    expect([...store.objects.keys()]).toEqual([
      TaskImageObjectKeys.of({ ownerUserId: taskIds.ada, sha256: id }),
    ]);
  });
});
