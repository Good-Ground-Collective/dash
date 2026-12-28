import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { researchThreadTable } from '#src/tasks/repositories/research-threads/research-threads-table.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/** What the rows of one workspace hang from. `set` tells the two workspaces' rows apart. */
export interface RequestParents {
  readonly set: '1' | '2';
  readonly workspaceId: string;
  readonly bench: string;
  readonly thread: string;
  readonly task: string;
}

/** The founding workspace and another one, each with a bench, a thread and a task. */
export class SeededRequestParents {
  static readonly OWN = SeededRequestParents.parents('1', foundingWorkspaceId);

  static readonly OTHER = SeededRequestParents.parents(
    '2',
    '30000000-0000-4000-8000-000000000003',
  );

  /** Empties what an earlier seed left, then stores both sets of parents as the owner. */
  static async seed(database: PostgresDatabase): Promise<void> {
    const system = database.system;
    for (const table of [researchThreadTable, serviceProfileTable, userTable]) {
      await system.delete(table);
    }

    for (const parents of [
      SeededRequestParents.OWN,
      SeededRequestParents.OTHER,
    ]) {
      await SeededRequestParents.store(database, parents);
    }
  }

  /** The bench's service account also owns the other rows, to keep to one user a workspace. */
  private static async store(
    database: PostgresDatabase,
    parents: RequestParents,
  ): Promise<void> {
    const { workspaceId, bench, thread, task } = parents;
    const system = database.system;
    await system
      .insert(workspaceTable)
      .values({ id: workspaceId, name: `Team ${parents.set}` })
      .onConflictDoNothing();
    await system
      .insert(userTable)
      .values({ id: bench, name: bench, email: `${bench}@example.com` });
    await system.insert(serviceProfileTable).values({
      principalId: bench,
      ownerUserId: bench,
      workspaceId,
      benchId: bench,
      description: 'A bench',
    });
    await system.insert(researchThreadTable).values({
      id: thread,
      workspaceId,
      ownerUserId: bench,
      title: 'A thread',
    });
    await system.insert(taskTable).values({
      id: task,
      workspaceId,
      threadId: thread,
      origin: 'new',
      ownerUserId: bench,
      benchName: 'bench',
      kind: 'research',
      question: 'Why?',
    });
  }

  private static parents(
    set: RequestParents['set'],
    workspaceId: string,
  ): RequestParents {
    const id = (kind: number) =>
      `${kind}0000000-0000-4000-8000-00000000000${set}`;
    return {
      set,
      workspaceId,
      bench: id(4),
      thread: id(5),
      task: id(6),
    };
  }
}
