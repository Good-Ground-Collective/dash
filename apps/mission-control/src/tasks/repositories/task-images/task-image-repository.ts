import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';

import type { Database } from '#src/platform/services/database/database.ts';
import { TaskStoreWriteError } from '#src/tasks/errors.ts';
import type {
  NewTaskImage,
  TaskImage,
} from '#src/tasks/images/contracts/task-images.ts';
import { taskImageTable } from '#src/tasks/repositories/task-images/task-images-table.ts';

const drizzleTaskImageRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface TaskImageRepository {
  /** Notes the image for its task. An image the task already holds is left as it was and comes back with `created` false. */
  record(image: NewTaskImage): Promise<{ image: TaskImage; created: boolean }>;
  /** The task's image with this sha256, or `null` when it has none. */
  find(props: { taskId: string; sha256: string }): Promise<TaskImage | null>;
  /** The task's images among `sha256s`. */
  findMany(props: {
    taskId: string;
    sha256s: readonly string[];
  }): Promise<TaskImage[]>;
  /** Deletes the task's images and answers the object keys no other image names any more, so the objects can go too. */
  removeForTask(taskId: string): Promise<string[]>;
}

export class DrizzleTaskImageRepository implements TaskImageRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleTaskImageRepositoryPropsSchema>) {
    this.database = drizzleTaskImageRepositoryPropsSchema.parse(props).database;
  }

  async record(
    image: NewTaskImage,
  ): Promise<{ image: TaskImage; created: boolean }> {
    const [row] = await this.database.orm
      .insert(taskImageTable)
      .values(image)
      .onConflictDoNothing()
      .returning();
    if (row !== undefined) {
      return { image: row, created: true };
    }

    const held = await this.find(image);
    if (held === null) {
      throw new TaskStoreWriteError({ record: 'task image' });
    }
    return { image: held, created: false };
  }

  async find(props: {
    taskId: string;
    sha256: string;
  }): Promise<TaskImage | null> {
    const [row] = await this.database.orm
      .select()
      .from(taskImageTable)
      .where(
        and(
          eq(taskImageTable.taskId, props.taskId),
          eq(taskImageTable.sha256, props.sha256),
        ),
      );
    return row ?? null;
  }

  async findMany(props: {
    taskId: string;
    sha256s: readonly string[];
  }): Promise<TaskImage[]> {
    if (props.sha256s.length === 0) {
      return [];
    }
    return this.database.orm
      .select()
      .from(taskImageTable)
      .where(
        and(
          eq(taskImageTable.taskId, props.taskId),
          inArray(taskImageTable.sha256, [...props.sha256s]),
        ),
      );
  }

  async removeForTask(taskId: string): Promise<string[]> {
    return this.database.orm.transaction(async (transaction) => {
      const removed = await transaction
        .delete(taskImageTable)
        .where(eq(taskImageTable.taskId, taskId))
        .returning({ objectKey: taskImageTable.objectKey });
      const keys = [...new Set(removed.map((row) => row.objectKey))];
      if (keys.length === 0) {
        return [];
      }

      const stillNamed = await transaction
        .select({ objectKey: taskImageTable.objectKey })
        .from(taskImageTable)
        .where(inArray(taskImageTable.objectKey, keys));
      const kept = new Set(stillNamed.map((row) => row.objectKey));
      return keys.filter((key) => !kept.has(key));
    });
  }
}
