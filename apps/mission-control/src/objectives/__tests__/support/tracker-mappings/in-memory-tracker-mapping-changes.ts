import { z } from 'zod';

import type { InMemoryTrackerMappings } from '#src/objectives/__tests__/support/tracker-mappings/in-memory-tracker-mappings.ts';
import type { TrackerMappingChangeRepository } from '#src/objectives/repositories/tracker-mapping-changes/tracker-mapping-change-repository.ts';
import type { Transaction } from '#src/platform/services/database/database.ts';

const inMemoryTrackerMappingChangesPropsSchema = z.object({
  mappings: z.custom<InMemoryTrackerMappings>(),
});

/** Runs a change over the mappings in memory, undoing it when it throws. */
export class InMemoryTrackerMappingChanges implements TrackerMappingChangeRepository {
  /** The connections the next priority restage answers. */
  restagedConnections: string[] = [];
  readonly restagedPriorities: string[] = [];
  private readonly mappings: InMemoryTrackerMappings;

  constructor(props: z.input<typeof inMemoryTrackerMappingChangesPropsSchema>) {
    this.mappings =
      inMemoryTrackerMappingChangesPropsSchema.parse(props).mappings;
  }

  async atomically<T>(
    _workspaceId: string,
    work: (transaction: Transaction) => Promise<T>,
  ): Promise<T> {
    const rollBack = this.mappings.snapshot();
    try {
      // SAFETY: the in-memory repositories never read the transaction they are handed.
      return await work({} as Transaction);
    } catch (error) {
      rollBack();
      throw error;
    }
  }

  async restagePriorities(props: { mappingId: string }): Promise<string[]> {
    this.restagedPriorities.push(props.mappingId);
    return this.restagedConnections;
  }
}
