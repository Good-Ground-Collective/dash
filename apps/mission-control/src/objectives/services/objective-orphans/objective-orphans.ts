import { z } from 'zod';

import type { ObjectiveOrphanRepository } from '#src/objectives/repositories/objective-orphans/objective-orphan-repository.ts';
import type { ObjectiveAttention } from '#src/objectives/services/objective-attention/objective-attention.ts';

const unkeptOrphanDays = 30;
const millisecondsPerDay = 86_400_000;

const objectiveOrphansPropsSchema = z.object({
  orphans: z.custom<ObjectiveOrphanRepository>(),
  attention: z.custom<ObjectiveAttention>(),
});

export interface ObjectiveOrphans {
  sweep(props: { now: Date }): Promise<{ recorded: number; removed: number }>;
}

/**
 * Looks after overlays whose objective is gone. Syncs record the orphans they prune; this
 * catches the rest, such as a removed connection, and removes an orphan nobody chose to keep
 * once it has been orphaned for more than 30 days.
 */
export class TrackedObjectiveOrphans implements ObjectiveOrphans {
  private readonly orphans: ObjectiveOrphanRepository;
  private readonly attention: ObjectiveAttention;

  constructor(props: z.input<typeof objectiveOrphansPropsSchema>) {
    const parsed = objectiveOrphansPropsSchema.parse(props);
    this.orphans = parsed.orphans;
    this.attention = parsed.attention;
  }

  async sweep(props: {
    now: Date;
  }): Promise<{ recorded: number; removed: number }> {
    const recorded = await this.orphans.recordMissingNodes();
    for (const orphan of recorded) {
      await this.attention.raise(orphan);
    }

    const removed = await this.orphans.removeUnkept({
      orphanedBefore: new Date(
        props.now.getTime() - unkeptOrphanDays * millisecondsPerDay,
      ),
    });
    for (const { userId, nodeId } of removed) {
      await this.attention.clear({ userId, nodeId });
    }

    return { recorded: recorded.length, removed: removed.length };
  }
}
