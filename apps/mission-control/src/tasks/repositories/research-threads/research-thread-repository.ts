import { and, desc, eq, isNotNull, notExists } from 'drizzle-orm';
import { z } from 'zod';

import type { Database } from '#src/platform/services/database/database.ts';
import type {
  NewResearchThread,
  ResearchThread,
} from '#src/tasks/contracts/task.ts';
import type { ThreadStatus } from '#src/tasks/definitions/task-states/task-states.ts';
import { TaskStoreWriteError } from '#src/tasks/errors.ts';
import { researchThreadTable } from '#src/tasks/repositories/research-threads/research-threads-table.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

const drizzleResearchThreadRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface ResearchThreadRepository {
  /** Starts a thread, open, at `now`. */
  insert(props: {
    thread: NewResearchThread;
    now: Date;
  }): Promise<ResearchThread>;
  /** The workspace's thread, or `null` when the workspace has none with that id. */
  find(props: {
    workspaceId: string;
    threadId: string;
  }): Promise<ResearchThread | null>;
  /** The workspace's threads, most recently updated first, limited to `status` when given. */
  list(props: {
    workspaceId: string;
    status?: ThreadStatus | undefined;
  }): Promise<ResearchThread[]>;
  /** The workspace's threads linked to the objective `scopeId`, newest first, leaving out threads that hold a mission. */
  listForObjective(props: {
    workspaceId: string;
    scopeId: string;
  }): Promise<ResearchThread[]>;
  /** Marks the thread open or answered at `now`, or returns `null` when it is not the workspace's. Answered records when; open clears it. */
  setStatus(props: {
    workspaceId: string;
    threadId: string;
    status: ThreadStatus;
    now: Date;
  }): Promise<ResearchThread | null>;
  /** Records that the thread had activity at `now`. */
  touch(props: { threadId: string; now: Date }): Promise<void>;
}

export class DrizzleResearchThreadRepository implements ResearchThreadRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleResearchThreadRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleResearchThreadRepositoryPropsSchema.parse(props).database;
  }

  async insert(props: {
    thread: NewResearchThread;
    now: Date;
  }): Promise<ResearchThread> {
    const [row] = await this.database.orm
      .insert(researchThreadTable)
      .values({
        ...props.thread,
        createdAt: props.now,
        updatedAt: props.now,
      })
      .returning();
    if (row === undefined) {
      throw new TaskStoreWriteError({ record: 'research thread' });
    }
    return row;
  }

  async find(props: {
    workspaceId: string;
    threadId: string;
  }): Promise<ResearchThread | null> {
    const [row] = await this.database.orm
      .select()
      .from(researchThreadTable)
      .where(
        and(
          eq(researchThreadTable.id, props.threadId),
          eq(researchThreadTable.workspaceId, props.workspaceId),
        ),
      );
    return row ?? null;
  }

  async list(props: {
    workspaceId: string;
    status?: ThreadStatus | undefined;
  }): Promise<ResearchThread[]> {
    return this.database.orm
      .select()
      .from(researchThreadTable)
      .where(
        and(
          eq(researchThreadTable.workspaceId, props.workspaceId),
          props.status === undefined
            ? undefined
            : eq(researchThreadTable.status, props.status),
        ),
      )
      .orderBy(desc(researchThreadTable.updatedAt));
  }

  async listForObjective(props: {
    workspaceId: string;
    scopeId: string;
  }): Promise<ResearchThread[]> {
    return this.database.orm
      .select()
      .from(researchThreadTable)
      .where(
        and(
          eq(researchThreadTable.workspaceId, props.workspaceId),
          eq(researchThreadTable.scopeId, props.scopeId),
          notExists(this.missionTasksOfThread()),
        ),
      )
      .orderBy(
        desc(researchThreadTable.createdAt),
        desc(researchThreadTable.id),
      );
  }

  async setStatus(props: {
    workspaceId: string;
    threadId: string;
    status: ThreadStatus;
    now: Date;
  }): Promise<ResearchThread | null> {
    const [row] = await this.database.orm
      .update(researchThreadTable)
      .set({
        status: props.status,
        updatedAt: props.now,
        answeredAt: props.status === 'answered' ? props.now : null,
      })
      .where(
        and(
          eq(researchThreadTable.id, props.threadId),
          eq(researchThreadTable.workspaceId, props.workspaceId),
        ),
      )
      .returning();
    return row ?? null;
  }

  async touch(props: { threadId: string; now: Date }): Promise<void> {
    await this.database.orm
      .update(researchThreadTable)
      .set({ updatedAt: props.now })
      .where(eq(researchThreadTable.id, props.threadId));
  }

  private missionTasksOfThread() {
    return this.database.orm
      .select({ id: taskTable.id })
      .from(taskTable)
      .where(
        and(
          eq(taskTable.threadId, researchThreadTable.id),
          isNotNull(taskTable.missionObjectiveId),
        ),
      );
  }
}
