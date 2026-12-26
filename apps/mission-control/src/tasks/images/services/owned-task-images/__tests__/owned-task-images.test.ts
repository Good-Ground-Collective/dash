import { beforeEach, describe, expect, it } from 'vitest';

import { TaskImageFixtures } from '#src/tasks/__tests__/support/images/task-image-fixtures.ts';
import { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import {
  TaskAlreadyEndedError,
  TaskNotChatError,
  TaskNotFoundError,
} from '#src/tasks/errors.ts';
import { TaskImageObjectKeys } from '#src/tasks/images/contracts/task-image-object-keys.ts';
import { taskImageMaxBytes } from '#src/tasks/images/definitions/task-image-limits/task-image-limits.ts';
import {
  TaskImageRefusedError,
  TaskImagesUnavailableError,
} from '#src/tasks/images/errors.ts';
import { InMemoryTaskImageServices } from '#src/tasks/__tests__/support/images/in-memory-task-image-services.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let services: TaskServicesWorld;
beforeEach(() => {
  services = new TaskServicesWorld();
});

const ada = taskIds.ada;

describe('StoredOwnedTaskImages stores', () => {
  it('stores a PNG, a JPEG and a WebP under the owner’s key and names each by its digest', async () => {
    const chat = await services.chatAsked();
    const png = await TaskImageFixtures.png();
    const jpeg = await TaskImageFixtures.jpeg();
    const webp = await TaskImageFixtures.webp();

    const results = [
      await services.upload(chat.id, png),
      await services.upload(chat.id, jpeg),
      await services.upload(chat.id, webp),
    ];

    expect(results).toMatchObject([
      { outcome: 'created', image: { mediaType: 'image/png' } },
      { outcome: 'created', image: { mediaType: 'image/jpeg' } },
      { outcome: 'created', image: { mediaType: 'image/webp' } },
    ]);
    const key = TaskImageObjectKeys.of({
      ownerUserId: ada,
      sha256: TaskImageFixtures.sha256(png),
    });
    expect(key).toBe(`tasks/${ada}/${TaskImageFixtures.sha256(png)}`);
    expect(services.images.store?.objects.get(key)).toMatchObject({
      contentType: 'image/png',
    });
  });

  it('stores an image sent twice once', async () => {
    const chat = await services.chatAsked();
    const png = await TaskImageFixtures.png();

    const first = await services.upload(chat.id, png);
    const second = await services.upload(chat.id, png);

    expect(first.outcome).toBe('created');
    expect(second.outcome).toBe('duplicate');
    expect(services.images.store?.objects.size).toBe(1);
  });

  it('keeps one object for an image sent for two of the owner’s chats, and a row for each', async () => {
    const first = await services.chatAsked();
    const second = await services.chatAsked({ question: 'And here?' });
    const png = await TaskImageFixtures.png();

    await services.upload(first.id, png);
    const again = await services.upload(second.id, png);

    expect(again.outcome).toBe('created');
    expect(services.images.store?.objects.size).toBe(1);
  });
});

describe('StoredOwnedTaskImages refusals', () => {
  it('refuses an image over 5 MiB with `too-large`, and stores nothing', async () => {
    const chat = await services.chatAsked();
    const body = await TaskImageFixtures.pngOfAtLeast(taskImageMaxBytes);

    const result = await services.upload(chat.id, body);

    expect(result).toMatchObject({ outcome: 'refused', issue: 'too-large' });
    expect(services.images.store?.objects.size).toBe(0);
  });

  it('refuses an image that does not hash to the path with `hash-mismatch`', async () => {
    const chat = await services.chatAsked();
    const png = await TaskImageFixtures.png();

    const result = await services.images.owned.upload({
      ownerUserId: ada,
      workspaceId: foundingWorkspaceId,
      taskId: chat.id,
      sha256: TaskImageFixtures.sha256(await TaskImageFixtures.png(9)),
      body: png,
    });

    expect(result).toMatchObject({
      outcome: 'refused',
      issue: 'hash-mismatch',
    });
    expect(services.images.store?.objects.size).toBe(0);
  });

  it('refuses a GIF, text and an empty body with `unsupported-media-type`', async () => {
    const chat = await services.chatAsked();

    const results = [
      await services.upload(chat.id, await TaskImageFixtures.gif()),
      await services.upload(chat.id, Buffer.from('not an image')),
      await services.upload(chat.id, Buffer.alloc(0)),
    ];

    expect(results).toMatchObject([
      { outcome: 'refused', issue: 'unsupported-media-type' },
      { outcome: 'refused', issue: 'unsupported-media-type' },
      { outcome: 'refused', issue: 'unsupported-media-type' },
    ]);
    expect(services.images.store?.objects.size).toBe(0);
  });
});

describe('StoredOwnedTaskImages for a task or a Dash it cannot serve', () => {
  it('refuses another person’s task as not found', async () => {
    const chat = await services.chatAsked();
    const png = await TaskImageFixtures.png();

    await expect(
      services.images.owned.upload({
        ownerUserId: taskIds.grace,
        workspaceId: foundingWorkspaceId,
        taskId: chat.id,
        sha256: TaskImageFixtures.sha256(png),
        body: png,
      }),
    ).rejects.toThrow(TaskNotFoundError);
    expect(services.images.store?.objects.size).toBe(0);
  });

  it('refuses a task that is not a chat, and stores nothing', async () => {
    const research = await services.asked();

    await expect(
      services.upload(research.id, await TaskImageFixtures.png()),
    ).rejects.toThrow(TaskNotChatError);
    expect(services.images.store?.objects.size).toBe(0);
  });

  it('refuses a chat that ended, and stores nothing', async () => {
    const chat = await services.chatAsked();
    await services.queue.cancel({ ownerUserId: ada, taskId: chat.id });

    await expect(
      services.upload(chat.id, await TaskImageFixtures.png()),
    ).rejects.toThrow(TaskAlreadyEndedError);
    expect(services.images.store?.objects.size).toBe(0);
  });

  it('rejects with unavailable and reports itself unavailable without artifact storage', async () => {
    const chat = await services.chatAsked();
    const unconfigured = new InMemoryTaskImageServices({
      world: services.world,
      configured: false,
    });
    const png = await TaskImageFixtures.png();

    await expect(
      unconfigured.owned.upload({
        ownerUserId: ada,
        workspaceId: foundingWorkspaceId,
        taskId: chat.id,
        sha256: TaskImageFixtures.sha256(png),
        body: png,
      }),
    ).rejects.toThrow(TaskImagesUnavailableError);
    expect([
      services.images.owned.available,
      unconfigured.owned.available,
    ]).toEqual([true, false]);
  });
});

describe('StoredOwnedTaskImages checks of the images a message names', () => {
  it('passes the owner’s uploads for the chat, up to 4, and a message with none', async () => {
    const chat = await services.chatAsked();
    const ids = [
      await services.uploaded(chat.id, 1),
      await services.uploaded(chat.id, 2),
      await services.uploaded(chat.id, 3),
      await services.uploaded(chat.id, 4),
    ];

    await expect(
      services.images.owned.check({
        ownerUserId: ada,
        taskId: chat.id,
        imageIds: ids,
      }),
    ).resolves.toBeUndefined();
    await expect(
      services.images.owned.check({
        ownerUserId: ada,
        taskId: chat.id,
        imageIds: [],
      }),
    ).resolves.toBeUndefined();
  });

  it('refuses a fifth image, an unknown id, and an image uploaded for another chat or by another person', async () => {
    const chat = await services.chatAsked();
    const other = await services.chatAsked({ question: 'Another?' });
    const ids = [
      await services.uploaded(chat.id, 1),
      await services.uploaded(chat.id, 2),
      await services.uploaded(chat.id, 3),
      await services.uploaded(chat.id, 4),
      await services.uploaded(chat.id, 5),
    ];
    const foreignToChat = await services.uploaded(other.id, 6);
    const check = (ownerUserId: string, imageIds: string[]) =>
      services.images.owned.check({
        ownerUserId,
        taskId: chat.id,
        imageIds,
      });

    await expect(check(ada, ids)).rejects.toThrow(TaskImageRefusedError);
    await expect(check(ada, ['image-1'])).rejects.toThrow(
      TaskImageRefusedError,
    );
    await expect(check(ada, [foreignToChat])).rejects.toThrow(
      TaskImageRefusedError,
    );
    await expect(check(taskIds.grace, [ids[0] ?? ''])).rejects.toThrow(
      TaskImageRefusedError,
    );
  });
});

describe('StoredOwnedTaskImages checks of repeated ids', () => {
  it('refuses five copies of one uploaded id, since a message may carry at most 4 ids', async () => {
    const chat = await services.chatAsked();
    const id = await services.uploaded(chat.id, 1);

    await expect(
      services.images.owned.check({
        ownerUserId: ada,
        taskId: chat.id,
        imageIds: [id, id, id, id, id],
      }),
    ).rejects.toThrow(TaskImageRefusedError);
  });
});
