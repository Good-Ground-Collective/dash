import { z } from 'zod';
import type { ObjectiveSync } from '#lib/api/objective-sync/http-objective-sync.ts';
import type { ObjectiveSyncStarted } from '#lib/api/objective-sync/objective-sync-contracts.ts';

const recordedObjectiveSyncPropsSchema = z.object({
  refusal: z.instanceof(Error).nullable().default(null),
});

export type RecordedObjectiveSyncProps = z.input<
  typeof recordedObjectiveSyncPropsSchema
>;

/** Tracker syncs, each recorded, and refused with `refusal` when there is one. */
export class RecordedObjectiveSync implements ObjectiveSync {
  readonly asked: string[] = [];

  private readonly refusal: Error | null;

  constructor(props: RecordedObjectiveSyncProps) {
    this.refusal = recordedObjectiveSyncPropsSchema.parse(props).refusal;
  }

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
