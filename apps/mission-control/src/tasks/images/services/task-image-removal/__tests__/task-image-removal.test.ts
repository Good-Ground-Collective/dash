import { beforeEach, describe, expect, it } from 'vitest';

import { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskImageObjectKeys } from '#src/tasks/images/contracts/task-image-object-keys.ts';

let services: TaskServicesWorld;
beforeEach(() => {
  services = new TaskServicesWorld();
});

describe('StoredTaskImageRemoval', () => {
  it('deletes the task’s image rows and their stored objects', async () => {
    const chat = await services.chatAsked();
    const id = await services.uploaded(chat.id, 1);

    await services.images.removal.removeFor({ taskId: chat.id });

    expect(
      await services.world.images.find({ taskId: chat.id, sha256: id }),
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
      await services.world.images.find({ taskId: first.id, sha256: id }),
    ).toBeNull();
    expect(
      await services.world.images.find({ taskId: second.id, sha256: id }),
    ).not.toBeNull();
    expect([...(services.images.store?.objects.keys() ?? [])]).toEqual([
      TaskImageObjectKeys.of({ ownerUserId: taskIds.ada, sha256: id }),
    ]);
  });
});
