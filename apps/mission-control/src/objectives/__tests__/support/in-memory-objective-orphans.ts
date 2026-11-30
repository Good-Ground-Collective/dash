import type { OrphanedOverlay } from '#src/objectives/contracts/objective-orphans.ts';
import type { ObjectiveOrphanRepository } from '#src/objectives/repositories/objective-orphans/objective-orphan-repository.ts';

/** An orphan repository that holds no orphans, for tests that never sweep. */
export class InMemoryObjectiveOrphans implements ObjectiveOrphanRepository {
  async recordMissingNodes(): Promise<OrphanedOverlay[]> {
    return [];
  }

  async removeUnkept(): Promise<{ userId: string; nodeId: string }[]> {
    return [];
  }

  async unkept(): Promise<OrphanedOverlay[]> {
    return [];
  }
}
