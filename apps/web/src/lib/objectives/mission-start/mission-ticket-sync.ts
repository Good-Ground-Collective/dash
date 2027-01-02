import { z } from 'zod';
import type { ObjectiveSync } from '#lib/api/objective-sync/http-objective-sync.ts';
import { ObjectiveSyncCooldownError } from '#lib/api/objective-sync/objective-sync-cooldown-error.ts';

export const onceMissionTicketSyncPropsSchema = z.object({
  sync: z.custom<ObjectiveSync>(),
  objectiveId: z.string(),
});

export type OnceMissionTicketSyncProps = z.input<
  typeof onceMissionTicketSyncPropsSchema
>;

/** The tracker sync asked for when a mission's tickets aren't ready. */
export interface MissionTicketSync {
  /** Never rejects. */
  ask(): Promise<void>;
}

/** Asks on the first call only. A refusal is not the person's to act on, so none is thrown. */
export class OnceMissionTicketSync implements MissionTicketSync {
  private readonly sync: ObjectiveSync;
  private readonly objectiveId: string;
  private asked = false;

  constructor(props: OnceMissionTicketSyncProps) {
    const valid = onceMissionTicketSyncPropsSchema.parse(props);
    this.sync = valid.sync;
    this.objectiveId = valid.objectiveId;
  }

  async ask(): Promise<void> {
    if (this.asked) return;
    this.asked = true;

    try {
      await this.sync.syncNow({ id: this.objectiveId });
    } catch (error) {
      if (error instanceof ObjectiveSyncCooldownError) return;
      console.warn(`Mission Control did not start a sync: ${String(error)}`);
    }
  }
}
