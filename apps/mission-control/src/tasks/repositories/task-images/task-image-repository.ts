import { and, eq, inArray, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { z } from 'zod';

import type { Database } from '#src/platform/services/database/database.ts';
import type { TaskPlace } from '#src/tasks/contracts/task-operations.ts';
import { TaskStoreWriteError } from '#src/tasks/errors.ts';
import type {
  NewTaskImage,
  TaskImage,
} from '#src/tasks/images/contracts/task-image.ts';
import { taskImageTable } from '#src/tasks/repositories/task-images/task-images-table.ts';

type Transaction = Parameters<Parameters<NodePgDatabase['transaction']>[0]>[0];

const drizzleTaskImageRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface TaskImageRepository {
  /** Notes the image for its task. An image the task already holds is left as it was and comes back with `created` false. Otherwise `ensureObject` runs before the row is noted, while nothing can remove the object the row names, and puts the image's object back in the store if a removal took it. The object itself is stored before `record` is called, so the database connection is held only for the lock, that check and the row, never for a full upload. */
  record(
    image: NewTaskImage,
    props: { workspaceId: string; ensureObject?: () => Promise<void> },
  ): Promise<{ image: TaskImage; created: boolean }>;
  /** The task's image with this sha256, or `null` when it has none. */
  find(props: TaskPlace & { sha256: string }): Promise<TaskImage | null>;
  /** The task's images among `sha256s`. */
  findMany(
    props: TaskPlace & { sha256s: readonly string[] },
  ): Promise<TaskImage[]>;
  /** Deletes the task's images and answers the object keys no other image names any more. `remove` is given those keys and deletes their objects while no upload can note an image for them, so no row is left naming an object that is gone. */
  removeForTask(
    taskId: string,
    props?: { remove?: (objectKeys: string[]) => Promise<void> },
  ): Promise<string[]>;
}

export class DrizzleTaskImageRepository implements TaskImageRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleTaskImageRepositoryPropsSchema>) {
    this.database = drizzleTaskImageRepositoryPropsSchema.parse(props).database;
  }

  async record(
    image: NewTaskImage,
    props: { workspaceId: string; ensureObject?: () => Promise<void> },
  ): Promise<{ image: TaskImage; created: boolean }> {
    return this.database.inWorkspace(props.workspaceId, async (transaction) => {
      await this.lock(transaction, [image.objectKey]);
      const [held] = await transaction
        .select()
        .from(taskImageTable)
        .where(
          and(
            eq(taskImageTable.taskId, image.taskId),
            eq(taskImageTable.sha256, image.sha256),
          ),
        );
      if (held !== undefined) {
        return { image: held, created: false };
      }

      await props.ensureObject?.();
      const [row] = await transaction
        .insert(taskImageTable)
        .values(image)
        .returning();
      if (row === undefined) {
        throw new TaskStoreWriteError({ record: 'task image' });
      }
      return { image: row, created: true };
    });
  }

  async find(props: TaskPlace & { sha256: string }): Promise<TaskImage | null> {
    const [row] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select()
        .from(taskImageTable)
        .where(
          and(
            eq(taskImageTable.taskId, props.taskId),
            eq(taskImageTable.sha256, props.sha256),
          ),
        ),
    );
    return row ?? null;
  }

  async findMany(
    props: TaskPlace & { sha256s: readonly string[] },
  ): Promise<TaskImage[]> {
    if (props.sha256s.length === 0) {
      return [];
    }
    return this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select()
        .from(taskImageTable)
        .where(
          and(
            eq(taskImageTable.taskId, props.taskId),
            inArray(taskImageTable.sha256, [...props.sha256s]),
          ),
        ),
    );
  }

  async removeForTask(
    taskId: string,
    props: { remove?: (objectKeys: string[]) => Promise<void> } = {},
  ): Promise<string[]> {
    return this.database.system.transaction(async (transaction) => {
      const removed = await transaction
        .delete(taskImageTable)
        .where(eq(taskImageTable.taskId, taskId))
        .returning({ objectKey: taskImageTable.objectKey });
      const keys = [...new Set(removed.map((row) => row.objectKey))].toSorted();
      if (keys.length === 0) {
        return [];
      }

      await this.lock(transaction, keys);
      const stillNamed = await transaction
        .select({ objectKey: taskImageTable.objectKey })
        .from(taskImageTable)
        .where(inArray(taskImageTable.objectKey, keys));
      const kept = new Set(stillNamed.map((row) => row.objectKey));
      const unreferenced = keys.filter((key) => !kept.has(key));
      await props.remove?.(unreferenced);
      return unreferenced;
    });
  }

  /** Holds each key's lock until the transaction ends, in key order so two removals cannot wait on each other. */
  private async lock(
    transaction: Transaction,
    objectKeys: readonly string[],
  ): Promise<void> {
    for (const key of objectKeys.toSorted()) {
      await transaction.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`,
      );
    }
  }
}
