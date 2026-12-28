import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import type {
  NewTaskImage,
  TaskImage,
} from '#src/tasks/images/contracts/task-image.ts';
import type { TaskPlace } from '#src/tasks/contracts/task-operations.ts';
import { InMemoryKeyLocks } from '#src/tasks/__tests__/support/images/in-memory-key-locks.ts';
import type { TaskImageRepository } from '#src/tasks/repositories/task-images/task-image-repository.ts';

const inMemoryTaskImagesPropsSchema = z.object({
  stored: z.custom<TaskImage[]>((value) => Array.isArray(value)),
});

/** Task images held in memory, one per task and sha256 as the Postgres repository keeps them, with the same per-object-key serialisation of recording and removal. */
export class InMemoryTaskImages implements TaskImageRepository {
  private readonly stored: TaskImage[];
  private readonly locks = new InMemoryKeyLocks();

  constructor(props: z.input<typeof inMemoryTaskImagesPropsSchema>) {
    this.stored = inMemoryTaskImagesPropsSchema.parse(props).stored;
  }

  async record(
    image: NewTaskImage,
    props: { workspaceId: string; ensureObject?: () => Promise<void> },
  ): Promise<{ image: TaskImage; created: boolean }> {
    return this.locks.holding([image.objectKey], async () => {
      const held = await this.find({
        ...image,
        workspaceId: props.workspaceId,
      });
      if (held !== null) {
        return { image: held, created: false };
      }

      await props.ensureObject?.();
      const row: TaskImage = {
        ...image,
        id: randomUUID(),
        createdAt: new Date(),
      };
      this.stored.push(row);
      return { image: structuredClone(row), created: true };
    });
  }

  async find(props: TaskPlace & { sha256: string }): Promise<TaskImage | null> {
    const row = this.stored.find(
      (image) => image.taskId === props.taskId && image.sha256 === props.sha256,
    );
    return row === undefined ? null : structuredClone(row);
  }

  async findMany(
    props: TaskPlace & { sha256s: readonly string[] },
  ): Promise<TaskImage[]> {
    return this.stored
      .filter(
        (image) =>
          image.taskId === props.taskId && props.sha256s.includes(image.sha256),
      )
      .map((image) => structuredClone(image));
  }

  async removeForTask(
    taskId: string,
    props: { remove?: (objectKeys: string[]) => Promise<void> } = {},
  ): Promise<string[]> {
    const removed = this.stored.filter((image) => image.taskId === taskId);
    for (const image of removed) {
      this.stored.splice(this.stored.indexOf(image), 1);
    }
    const keys = [...new Set(removed.map((image) => image.objectKey))];

    return this.locks.holding(keys, async () => {
      const kept = new Set(this.stored.map((image) => image.objectKey));
      const unreferenced = keys.filter((key) => !kept.has(key));
      await props.remove?.(unreferenced);
      return unreferenced;
    });
  }
}
