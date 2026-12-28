import { createHash } from 'node:crypto';

import { z } from 'zod';

import type { ObjectStore } from '#src/artifacts/services/object-store/object-store.ts';
import {
  type OpenTaskChatLookup,
  RepositoryOpenTaskChatLookup,
} from '#src/tasks/chat/services/open-task-chat-lookup/open-task-chat-lookup.ts';
import { TaskImageObjectKeys } from '#src/tasks/images/contracts/task-image-object-keys.ts';
import type { TaskImageUploadResult } from '#src/tasks/images/contracts/task-image.ts';
import {
  type TaskImageMediaType,
  taskImageMaxBytes,
} from '#src/tasks/images/definitions/task-image-limits/task-image-limits.ts';
import type { TaskRequester } from '#src/tasks/contracts/task-requester.ts';
import type { TaskPlace } from '#src/tasks/contracts/task-operations.ts';
import {
  TaskImageNotFoundError,
  TaskImageRefusedError,
  TaskImagesUnavailableError,
} from '#src/tasks/images/errors.ts';
import { TaskImageMedia } from '#src/tasks/images/services/owned-task-images/task-image-media.ts';
import { chatMessageImagesMax } from '#src/tasks/definitions/task-transcript/task-transcript.ts';
import type { TaskImageRepository } from '#src/tasks/repositories/task-images/task-image-repository.ts';
import type { TaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';
import {
  type TaskStarterPresence,
  WorkspaceTaskStarterPresence,
} from '#src/tasks/services/task-starter-presence/task-starter-presence.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const storedOwnedTaskImagesPropsSchema = z.object({
  tasks: z.custom<Pick<TaskRepository, 'find' | 'findStartedBy'>>(),
  images: z.custom<Pick<TaskImageRepository, 'record' | 'find' | 'findMany'>>(),
  store: z
    .custom<ObjectStore>()
    .nullable()
    .describe(
      'Where the images are kept. Null while artifact storage is not configured.',
    ),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

export interface OwnedTaskImages {
  /** Whether images can be sent, which is when artifact storage is configured. */
  readonly available: boolean;
  /** Keeps one image for a chat of the workspace when it is a PNG, JPEG or WebP image within 5 MiB that hashes to `sha256`. An image the task already holds is a `duplicate` and is not written again. Rejects with `TaskImagesUnavailableError` without artifact storage, with `TaskNotFoundError` for a task that is not of the workspace, with `TaskNotChatError` for one that is not a chat, with `TaskAlreadyEndedError` for a chat that ended, and with `TaskStarterLeftError` when someone else uploads after the starter left, all before anything is stored. */
  upload(
    props: TaskRequester & {
      taskId: string;
      sha256: string;
      body: Buffer;
    },
  ): Promise<TaskImageUploadResult>;
  /** The bytes of an image uploaded for a task of the workspace, so the chat can show it again after a reload. Rejects with `TaskImageNotFoundError` for a task that is not of the workspace or has no such image, and bytes that are gone, so no one learns more than that there is nothing for them. */
  read(
    props: TaskRequester & { taskId: string; sha256: string },
  ): Promise<{ bytes: Uint8Array; mediaType: TaskImageMediaType }>;
  /** Passes when every id is an image uploaded for this task and there are at most 4. Rejects with `TaskImageRefusedError` otherwise. */
  check(props: TaskPlace & { imageIds: readonly string[] }): Promise<void>;
}

/** The images members send their workspace's chats, kept in the object store under their own key namespace and noted for the task they were sent to. */
export class StoredOwnedTaskImages implements OwnedTaskImages {
  private readonly tasks: Pick<TaskRepository, 'find'>;
  private readonly openChats: OpenTaskChatLookup;
  private readonly images: Pick<
    TaskImageRepository,
    'record' | 'find' | 'findMany'
  >;
  private readonly store: ObjectStore | null;
  private readonly starter: TaskStarterPresence;

  constructor(props: z.input<typeof storedOwnedTaskImagesPropsSchema>) {
    const parsed = storedOwnedTaskImagesPropsSchema.parse(props);
    this.tasks = parsed.tasks;
    this.openChats = new RepositoryOpenTaskChatLookup({ tasks: parsed.tasks });
    this.images = parsed.images;
    this.store = parsed.store;
    this.starter = new WorkspaceTaskStarterPresence(parsed);
  }

  get available(): boolean {
    return this.store !== null;
  }

  async upload(
    props: TaskRequester & {
      taskId: string;
      sha256: string;
      body: Buffer;
    },
  ): Promise<TaskImageUploadResult> {
    if (this.store === null) {
      throw new TaskImagesUnavailableError();
    }
    const task = await this.openChats.find(props);
    await this.starter.require({
      starterUserId: task.ownerUserId,
      askingUserId: props.userId,
      workspaceId: task.workspaceId,
    });

    const { sha256, body } = props;
    const inspected = await this.inspect({ sha256, body });
    if (inspected.outcome === 'refused') {
      return inspected.result;
    }
    const { mediaType } = inspected;

    const { workspaceId } = task;
    const held = await this.images.find({
      workspaceId,
      taskId: task.id,
      sha256,
    });
    if (held !== null) {
      return { outcome: 'duplicate', image: held };
    }

    const objectKey = TaskImageObjectKeys.of({
      ownerUserId: task.ownerUserId,
      sha256,
    });
    const ensureObject = (): Promise<void> =>
      this.ensureStored({ objectKey, body, mediaType });
    await ensureObject();
    const { image, created } = await this.images.record(
      {
        ownerUserId: task.ownerUserId,
        taskId: task.id,
        sha256,
        mediaType,
        bytes: body.byteLength,
        objectKey,
      },
      { workspaceId, ensureObject },
    );
    return { outcome: created ? 'created' : 'duplicate', image };
  }

  async read(
    props: TaskRequester & { taskId: string; sha256: string },
  ): Promise<{ bytes: Uint8Array; mediaType: TaskImageMediaType }> {
    const task = await this.tasks.find(props);
    const image =
      task === null
        ? null
        : await this.images.find({
            workspaceId: task.workspaceId,
            taskId: task.id,
            sha256: props.sha256,
          });
    const stored =
      image !== null && this.store !== null
        ? await this.store.get(image.objectKey)
        : null;
    if (image === null || stored === null) {
      throw new TaskImageNotFoundError({ sha256: props.sha256 });
    }
    return { bytes: stored.bytes, mediaType: image.mediaType };
  }

  async check(
    props: TaskPlace & { imageIds: readonly string[] },
  ): Promise<void> {
    if (props.imageIds.length > chatMessageImagesMax) {
      throw new TaskImageRefusedError({
        reason: `A message may carry at most ${chatMessageImagesMax} images.`,
      });
    }
    const ids = [...new Set(props.imageIds)];

    const held = await this.images.findMany({
      workspaceId: props.workspaceId,
      taskId: props.taskId,
      sha256s: ids,
    });
    const known = new Set(held.map((image) => image.sha256));
    const missing = ids.find((id) => !known.has(id));
    if (missing !== undefined) {
      throw new TaskImageRefusedError({
        reason: `Image “${missing}” was not uploaded for this chat.`,
      });
    }
  }

  /** Puts the image's object in the store unless it is already there. Content addressing means an object under the key already holds these bytes. */
  private async ensureStored(props: {
    objectKey: string;
    body: Buffer;
    mediaType: TaskImageMediaType;
  }): Promise<void> {
    const { store } = this;
    if (store === null) {
      throw new TaskImagesUnavailableError();
    }
    if ((await store.head(props.objectKey)) === null) {
      await store.put(props.objectKey, props.body, props.mediaType);
    }
  }

  /** Whether an image is within the size cap, hashes to `sha256` and is a PNG, JPEG or WebP image: its media type when it is, the refusal that says why not when it is not. */
  private async inspect(props: {
    sha256: string;
    body: Buffer;
  }): Promise<
    | { outcome: 'admitted'; mediaType: TaskImageMediaType }
    | { outcome: 'refused'; result: TaskImageUploadResult }
  > {
    const { sha256, body } = props;
    if (body.byteLength > taskImageMaxBytes) {
      return {
        outcome: 'refused',
        result: {
          outcome: 'refused',
          issue: 'too-large',
          message: `An image may be at most ${taskImageMaxBytes} bytes.`,
        },
      };
    }
    if (createHash('sha256').update(body).digest('hex') !== sha256) {
      return {
        outcome: 'refused',
        result: {
          outcome: 'refused',
          issue: 'hash-mismatch',
          message: 'The image does not hash to the sha256 in the path.',
        },
      };
    }
    const mediaType = await TaskImageMedia.of(body);
    if (mediaType === null) {
      return {
        outcome: 'refused',
        result: {
          outcome: 'refused',
          issue: 'unsupported-media-type',
          message: 'An image must be a PNG, JPEG or WebP image.',
        },
      };
    }
    return { outcome: 'admitted', mediaType };
  }
}
