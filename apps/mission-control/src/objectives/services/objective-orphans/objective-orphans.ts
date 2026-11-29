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
 * once it has been orphaned for more than 30 days. Raising is idempotent, so each sweep raises
 * every open orphan again, which covers a raise that failed after a sync.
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

    const removed = await this.orphans.removeUnkept({
      orphanedBefore: new Date(
        props.now.getTime() - unkeptOrphanDays * millisecondsPerDay,
      ),
    });
    for (const { userId, nodeId } of removed) {
      await this.attention.clear({ userId, nodeId });
    }
    for (const orphan of await this.orphans.unkept()) {
      await this.attention.raise(orphan);
    }

    return { recorded: recorded.length, removed: removed.length };
  }
}
