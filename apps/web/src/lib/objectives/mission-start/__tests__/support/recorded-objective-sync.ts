import type { ObjectiveSync } from '#lib/api/objective-sync/http-objective-sync.ts';
import type { ObjectiveSyncStarted } from '#lib/api/objective-sync/objective-sync-contracts.ts';

/** Tracker syncs, each recorded, and refused with `refusal` when there is one. */
export class RecordedObjectiveSync implements ObjectiveSync {
  readonly asked: string[] = [];

  constructor(private readonly refusal: Error | null = null) {}

  syncNow({ id }: { id: string }): Promise<ObjectiveSyncStarted> {
    this.asked.push(id);
    return this.refusal === null
      ? Promise.resolve({
          connectionId: 'github-orchard',
          startedAt: new Date('2027-01-02T10:00:00Z'),
        })
      : Promise.reject(this.refusal);
  }
}
