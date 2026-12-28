import { z } from 'zod';

import type { ObjectStore } from '#src/artifacts/services/object-store/object-store.ts';
import type { TaskImageMediaType } from '#src/tasks/images/definitions/task-image-limits/task-image-limits.ts';
import type { BenchPlace } from '#src/tasks/contracts/task-operations.ts';
import { TaskImageNotFoundError } from '#src/tasks/images/errors.ts';
import type { TaskImageRepository } from '#src/tasks/repositories/task-images/task-image-repository.ts';
import type { TaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';

const fencedBenchTaskImagesPropsSchema = z.object({
  tasks: z.custom<Pick<TaskRepository, 'held'>>(),
  images: z.custom<Pick<TaskImageRepository, 'find'>>(),
  store: z
    .custom<ObjectStore>()
    .nullable()
    .describe(
      'Where the images are kept. Null while artifact storage is not configured.',
    ),
});

export interface BenchTaskImages {
  /** The bytes of an image the owner attached to the task, for the bench that holds the task under `claimId`. Rejects with `TaskImageNotFoundError` for a bench that does not hold the task under that claim, for an image the task does not have, and when the bytes are gone, so no one learns more than that there is nothing for them. */
  read(
    props: BenchPlace & { taskId: string; claimId: string; sha256: string },
  ): Promise<{ bytes: Uint8Array; mediaType: TaskImageMediaType }>;
}

/** The bench's side of a chat's images. A read is fenced by the claim id, so a bench whose claim lapsed cannot read what the owner sent. */
export class FencedBenchTaskImages implements BenchTaskImages {
  private readonly tasks: Pick<TaskRepository, 'held'>;
  private readonly images: Pick<TaskImageRepository, 'find'>;
  private readonly store: ObjectStore | null;

  constructor(props: z.input<typeof fencedBenchTaskImagesPropsSchema>) {
    const parsed = fencedBenchTaskImagesPropsSchema.parse(props);
    this.tasks = parsed.tasks;
    this.images = parsed.images;
    this.store = parsed.store;
  }

  async read(
    props: BenchPlace & { taskId: string; claimId: string; sha256: string },
  ): Promise<{ bytes: Uint8Array; mediaType: TaskImageMediaType }> {
    const held = await this.tasks.held(props);
    const task = held.find(
      (candidate) =>
        candidate.id === props.taskId && candidate.claimId === props.claimId,
    );

    const image =
      task === undefined
        ? null
        : await this.images.find({
            workspaceId: task.workspaceId,
            taskId: task.id,
            sha256: props.sha256,
          });

    const stored =
      image === null || this.store === null
        ? null
        : await this.store.get(image.objectKey);

    if (image === null || stored === null) {
      throw new TaskImageNotFoundError({ sha256: props.sha256 });
    }
    return { bytes: stored.bytes, mediaType: image.mediaType };
  }
}
