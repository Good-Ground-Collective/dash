import { and, eq, isNull } from 'drizzle-orm';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';

/** The photo Better Auth keeps on a person's `user` row, which `get-session` sends as `image`. */
export interface PersonImageRepository {
  /** Gives the person a photo only when they have none. A photo already there is kept, and no row is written. */
  set(props: { userId: string; image: string }): Promise<void>;
}

export class DrizzlePersonImageRepository implements PersonImageRepository {
  private readonly executor: DatabaseExecutor;

  /** Pass a transaction as `executor` to write the photo together with the change that decides it. */
  constructor(props: { executor: DatabaseExecutor }) {
    this.executor = props.executor;
  }

  async set(props: { userId: string; image: string }): Promise<void> {
    await this.executor
      .update(userTable)
      .set({ image: props.image })
      .where(and(eq(userTable.id, props.userId), isNull(userTable.image)));
  }
}
