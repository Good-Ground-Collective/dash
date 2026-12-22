import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import type {
  NewTaskImage,
  TaskImage,
} from '#src/tasks/images/contracts/task-images.ts';
import type { TaskImageRepository } from '#src/tasks/repositories/task-images/task-image-repository.ts';

const inMemoryTaskImagesPropsSchema = z.object({
  stored: z.custom<TaskImage[]>((value) => Array.isArray(value)),
});

/** Task images held in memory, one per task and sha256 as the Postgres repository keeps them. */
export class InMemoryTaskImages implements TaskImageRepository {
  private readonly stored: TaskImage[];

  constructor(props: z.input<typeof inMemoryTaskImagesPropsSchema>) {
    this.stored = inMemoryTaskImagesPropsSchema.parse(props).stored;
  }

  async record(
    image: NewTaskImage,
  ): Promise<{ image: TaskImage; created: boolean }> {
    const held = await this.find(image);
    if (held !== null) {
      return { image: held, created: false };
    }
    const row: TaskImage = {
      ...image,
      id: randomUUID(),
      createdAt: new Date(),
    };
    this.stored.push(row);
    return { image: structuredClone(row), created: true };
  }

  async find(props: {
    taskId: string;
    sha256: string;
  }): Promise<TaskImage | null> {
    const row = this.stored.find(
      (image) => image.taskId === props.taskId && image.sha256 === props.sha256,
    );
    return row === undefined ? null : structuredClone(row);
  }

  async findMany(props: {
    taskId: string;
    sha256s: readonly string[];
  }): Promise<TaskImage[]> {
    return this.stored
      .filter(
        (image) =>
          image.taskId === props.taskId && props.sha256s.includes(image.sha256),
      )
      .map((image) => structuredClone(image));
  }

  async removeForTask(taskId: string): Promise<string[]> {
    const removed = this.stored.filter((image) => image.taskId === taskId);
    for (const image of removed) {
      this.stored.splice(this.stored.indexOf(image), 1);
    }
    const kept = new Set(this.stored.map((image) => image.objectKey));
    return [
      ...new Set(removed.map((image) => image.objectKey)).values(),
    ].filter((key) => !kept.has(key));
  }
}
