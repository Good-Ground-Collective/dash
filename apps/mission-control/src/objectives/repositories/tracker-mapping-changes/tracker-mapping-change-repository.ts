import { z } from 'zod';

import { TrackerPriorityRestaging } from '#src/objectives/repositories/tracker-mappings/tracker-priority-restaging.ts';
import type {
  Database,
  Transaction,
} from '#src/platform/services/database/database.ts';

/** What a change to a mapping needs beside the mapping's own rows. */
export interface TrackerMappingChangeRepository {
  /**
   * Runs `work` in one transaction of the workspace, so a change and its restaging land together
   * or not at all.
   */
  atomically<T>(
    workspaceId: string,
    work: (transaction: Transaction) => Promise<T>,
  ): Promise<T>;
  /**
   * Moves the mapping's stored tickets to the priority its rows now give them, answering the
   * connections that hold a ticket it re-staged.
   */
  restagePriorities(props: {
    mappingId: string;
    transaction: Transaction;
  }): Promise<string[]>;
}

const drizzleTrackerMappingChangeRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export class DrizzleTrackerMappingChangeRepository implements TrackerMappingChangeRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleTrackerMappingChangeRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleTrackerMappingChangeRepositoryPropsSchema.parse(props).database;
  }

  async atomically<T>(
    workspaceId: string,
    work: (transaction: Transaction) => Promise<T>,
  ): Promise<T> {
    return this.database.inWorkspace(workspaceId, work);
  }

  async restagePriorities(props: {
    mappingId: string;
    transaction: Transaction;
  }): Promise<string[]> {
    return TrackerPriorityRestaging.restage(props);
  }
}
