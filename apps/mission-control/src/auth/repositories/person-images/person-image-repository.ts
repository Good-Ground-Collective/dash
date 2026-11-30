import { eq } from 'drizzle-orm';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';

/** The photo Better Auth keeps on a person's `user` row, which `get-session` sends as `image`. */
export interface PersonImageRepository {
  /** Sets the person's photo, or clears it with `null`. */
  set(props: { userId: string; image: string | null }): Promise<void>;
}

export class DrizzlePersonImageRepository implements PersonImageRepository {
  private readonly executor: DatabaseExecutor;

  /** Pass a transaction as `executor` to write the photo together with the change that decides it. */
  constructor(props: { executor: DatabaseExecutor }) {
    this.executor = props.executor;
  }

  async set(props: { userId: string; image: string | null }): Promise<void> {
    await this.executor
      .update(userTable)
      .set({ image: props.image })
      .where(eq(userTable.id, props.userId));
  }
}
