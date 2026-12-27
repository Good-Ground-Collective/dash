import type { Transaction } from '#src/platform/services/database/database.ts';
import type {
  NewResearchThread,
  ResearchThread,
} from '#src/tasks/contracts/task.ts';
import { TaskStoreWriteError } from '#src/tasks/errors.ts';
import { researchThreadTable } from '#src/tasks/repositories/research-threads/research-threads-table.ts';

/** Stores a new thread, on its own or in the transaction that stores its first task. */
export class ThreadInsertion {
  /** Starts the thread, open, at `now`. */
  static async store(props: {
    executor: Pick<Transaction, 'insert'>;
    thread: NewResearchThread;
    now: Date;
  }): Promise<ResearchThread> {
    const [row] = await props.executor
      .insert(researchThreadTable)
      .values({ ...props.thread, createdAt: props.now, updatedAt: props.now })
      .returning();
    if (row === undefined) {
      throw new TaskStoreWriteError({ record: 'research thread' });
    }
    return row;
  }
}
