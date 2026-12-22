import { createHash } from 'node:crypto';

import { z } from 'zod';

import type { ObjectStore } from '#src/artifacts/services/object-store/object-store.ts';
import { TaskNotFoundError } from '#src/tasks/errors.ts';
import { TaskImageObjectKeys } from '#src/tasks/images/contracts/task-image-object-keys.ts';
import type { TaskImageUploadResult } from '#src/tasks/images/contracts/task-images.ts';
import { taskImageMaxBytes } from '#src/tasks/images/definitions/task-image-limits/task-image-limits.ts';
import {
  TaskImageRefusedError,
  TaskImagesUnavailableError,
} from '#src/tasks/images/errors.ts';
import { TaskImageMedia } from '#src/tasks/images/services/owned-task-images/task-image-media.ts';
import { chatMessageImagesMax } from '#src/tasks/definitions/task-transcript/task-transcript.ts';
import type { TaskImageRepository } from '#src/tasks/repositories/task-images/task-image-repository.ts';
import type { TaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';

const storedOwnedTaskImagesPropsSchema = z.object({
  tasks: z.custom<Pick<TaskRepository, 'find'>>(),
  images: z.custom<Pick<TaskImageRepository, 'record' | 'find' | 'findMany'>>(),
  store: z
    .custom<ObjectStore>()
    .nullable()
    .describe(
      'Where the images are kept. Null while artifact storage is not configured.',
    ),
});

export interface OwnedTaskImages {
  /** Whether images can be sent, which is when artifact storage is configured. */
  readonly available: boolean;
  /** Keeps one image for the person's task when it is a PNG, JPEG or WebP image within 5 MiB that hashes to `sha256`. An image the task already holds is a `duplicate` and is not written again. Rejects with `TaskImagesUnavailableError` without artifact storage, and with `TaskNotFoundError` for a task that is not the person's. */
  upload(props: {
    ownerUserId: string;
    taskId: string;
    sha256: string;
    body: Buffer;
  }): Promise<TaskImageUploadResult>;
  /** Passes when every id is an image this person uploaded for this task and there are at most 4. Rejects with `TaskImageRefusedError` otherwise. */
  check(props: {
    ownerUserId: string;
    taskId: string;
    imageIds: readonly string[];
  }): Promise<void>;
}

/** The images a person sends their chats, kept in the object store under their own key namespace and noted for the task they were sent to. */
export class StoredOwnedTaskImages implements OwnedTaskImages {
  private readonly tasks: Pick<TaskRepository, 'find'>;
  private readonly images: Pick<
    TaskImageRepository,
    'record' | 'find' | 'findMany'
  >;
  private readonly store: ObjectStore | null;

  constructor(props: z.input<typeof storedOwnedTaskImagesPropsSchema>) {
    const parsed = storedOwnedTaskImagesPropsSchema.parse(props);
    this.tasks = parsed.tasks;
    this.images = parsed.images;
    this.store = parsed.store;
  }

  get available(): boolean {
    return this.store !== null;
  }

  async upload(props: {
    ownerUserId: string;
    taskId: string;
    sha256: string;
    body: Buffer;
  }): Promise<TaskImageUploadResult> {
    if (this.store === null) {
      throw new TaskImagesUnavailableError();
    }
    const task = await this.tasks.find(props.ownerUserId, props.taskId);
    if (task === null) {
      throw new TaskNotFoundError({ taskId: props.taskId });
    }

    const { sha256, body } = props;
    if (body.byteLength > taskImageMaxBytes) {
      return {
        outcome: 'refused',
        issue: 'too-large',
        message: `An image may be at most ${taskImageMaxBytes} bytes.`,
      };
    }
    if (createHash('sha256').update(body).digest('hex') !== sha256) {
      return {
        outcome: 'refused',
        issue: 'hash-mismatch',
        message: 'The image does not hash to the sha256 in the path.',
      };
    }
    const mediaType = await TaskImageMedia.of(body);
    if (mediaType === null) {
      return {
        outcome: 'refused',
        issue: 'unsupported-media-type',
        message: 'An image must be a PNG, JPEG or WebP image.',
      };
    }

    const held = await this.images.find({ taskId: task.id, sha256 });
    if (held !== null) {
      return { outcome: 'duplicate', image: held };
    }
    const objectKey = TaskImageObjectKeys.of({
      ownerUserId: task.ownerUserId,
      sha256,
    });
    await this.store.put(objectKey, body, mediaType);
    const { image, created } = await this.images.record({
      ownerUserId: task.ownerUserId,
      taskId: task.id,
      sha256,
      mediaType,
      bytes: body.byteLength,
      objectKey,
    });
    return { outcome: created ? 'created' : 'duplicate', image };
  }

  async check(props: {
    ownerUserId: string;
    taskId: string;
    imageIds: readonly string[];
  }): Promise<void> {
    const ids = [...new Set(props.imageIds)];
    if (ids.length > chatMessageImagesMax) {
      throw new TaskImageRefusedError({
        reason: `A message may carry at most ${chatMessageImagesMax} images.`,
      });
    }

    const held = await this.images.findMany({
      taskId: props.taskId,
      sha256s: ids,
    });
    const known = new Set(
      held
        .filter((image) => image.ownerUserId === props.ownerUserId)
        .map((image) => image.sha256),
    );
    const missing = ids.find((id) => !known.has(id));
    if (missing !== undefined) {
      throw new TaskImageRefusedError({
        reason: `Image “${missing}” was not uploaded by you for this task.`,
      });
    }
  }
}
