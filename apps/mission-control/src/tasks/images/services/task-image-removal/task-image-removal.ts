import { z } from 'zod';

import type { ObjectStore } from '#src/artifacts/services/object-store/object-store.ts';
import type { TaskImageRepository } from '#src/tasks/repositories/task-images/task-image-repository.ts';

const storedTaskImageRemovalPropsSchema = z.object({
  images: z.custom<Pick<TaskImageRepository, 'removeForTask'>>(),
  store: z
    .custom<ObjectStore>()
    .nullable()
    .describe(
      'Where the images are kept. Null while artifact storage is not configured.',
    ),
});

export interface TaskImageRemoval {
  /** Deletes the task's images and the stored objects no other task of the owner's still holds. Call it before the task row is deleted, because the rows go with the task. */
  removeFor(props: { taskId: string }): Promise<void>;
}

/** Clears a task's images out of the database and the object store, which a database cascade alone would leave behind in the bucket. */
export class StoredTaskImageRemoval implements TaskImageRemoval {
  private readonly images: Pick<TaskImageRepository, 'removeForTask'>;
  private readonly store: ObjectStore | null;

  constructor(props: z.input<typeof storedTaskImageRemovalPropsSchema>) {
    const parsed = storedTaskImageRemovalPropsSchema.parse(props);
    this.images = parsed.images;
    this.store = parsed.store;
  }

  async removeFor(props: { taskId: string }): Promise<void> {
    const unreferenced = await this.images.removeForTask(props.taskId);
    const { store } = this;
    if (store === null) {
      return;
    }
    await Promise.all(unreferenced.map((key) => store.delete(key)));
  }
}
